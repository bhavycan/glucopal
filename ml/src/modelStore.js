import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getTf } from './tf.js';

/** Save a tfjs model + metadata as plain files (works with both tfjs backends). */
export async function saveModel(model, dir, meta = {}) {
  const tf = await getTf();
  mkdirSync(dir, { recursive: true });
  await model.save(tf.io.withSaveHandler(async (artifacts) => {
    const { weightData, ...rest } = artifacts;
    const buf = Buffer.from(weightData instanceof ArrayBuffer ? weightData : tf.io.concatenateArrayBuffers(weightData));
    writeFileSync(join(dir, 'weights.bin'), buf);
    writeFileSync(join(dir, 'model.json'), JSON.stringify({
      modelTopology: rest.modelTopology,
      weightSpecs: rest.weightSpecs,
      format: rest.format,
      generatedBy: rest.generatedBy,
      convertedBy: rest.convertedBy,
    }));
    return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: 'JSON' } };
  }));
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
}

/** Load a model saved by saveModel. Returns null when missing or unreadable. */
export async function loadModel(dir) {
  try {
    if (!existsSync(join(dir, 'model.json'))) return null;
    const tf = await getTf();
    const json = JSON.parse(readFileSync(join(dir, 'model.json'), 'utf8'));
    const bin = readFileSync(join(dir, 'weights.bin'));
    const weightData = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
    const model = await tf.loadLayersModel(tf.io.fromMemory({ modelTopology: json.modelTopology, weightSpecs: json.weightSpecs, weightData }));
    const meta = existsSync(join(dir, 'meta.json')) ? JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) : {};
    return { model, meta };
  } catch {
    return null;
  }
}
