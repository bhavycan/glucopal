// Optional sanity check of the pill recogniser on real pill photos from the US National Library of
// Medicine (C3PI). Each product has two independent photos: one teaches the recogniser (expanded into
// 12 views by data augmentation, standing in for the ~15 photos a user takes), the other tests it.
// Products never taught play "a pill you don't take". Usage: npm run pill-check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { getTf, getTfBackendName } from '../src/tf.js';
import { PILL, truncate, l2normalize, trainPillHead, classifyEmbedding, cosine } from '../src/vision/index.js';
import { parseNlmXml, choosePillCheckSet } from '../src/vision/nlm.js';
import { mulberry32 } from '../src/sim/random.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAW = join(root, 'data', 'raw', 'nlm-pills');
const OUT = join(process.env.GLUCOPAL_MODELS_DIR || join(root, 'server', 'data', 'models'), 'pill-check.json');
const MODEL_DIR = join(root, 'client', 'public', 'models', 'mobilenet_v1_0.50_224');
const BASE = 'https://data.lhncbc.nlm.nih.gov/public/Pills/PillProjectDisc1';
const SOURCE = 'C3PI pill images, U.S. National Library of Medicine (PillProjectDisc1)';
const VIEWS = 12;

async function cached(url, path) {
  if (!existsSync(path)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(path);
}

async function loadExtractor(tf) {
  const json = JSON.parse(readFileSync(join(MODEL_DIR, 'model.json'), 'utf8'));
  const all = Buffer.concat(json.weightsManifest.flatMap((g) => g.paths.map((p) => readFileSync(join(MODEL_DIR, p)))));
  const weightData = all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
  const full = await tf.loadLayersModel(tf.io.fromMemory({ modelTopology: json.modelTopology, weightSpecs: json.weightsManifest.flatMap((g) => g.weights), weightData }));
  return truncate(tf, full);
}

function decode(tf, buf) {
  const { width, height, data } = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 1024 });
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) { rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2]; }
  return tf.tensor3d(rgb, [height, width, 3], 'int32');
}

/** Square crop boxes around the centre (where the pill is), as fractions of the image. */
function box(h, w, size, dy = 0, dx = 0) {
  const side = size * Math.min(h, w);
  const y = h / 2 - side / 2 + dy * side;
  const x = w / 2 - side / 2 + dx * side;
  return [y / h, x / w, (y + side) / h, (x + side) / w];
}

/** Embeddings of several views of one photo: augmented for teaching, a single centre crop for testing. */
function embedViews(tf, extractor, img, augment, rng) {
  const [h, w] = img.shape;
  const boxes = augment
    ? Array.from({ length: VIEWS }, () => box(h, w, 0.3 + rng() * 0.25, (rng() - 0.5) * 0.15, (rng() - 0.5) * 0.15))
    : [box(h, w, 0.4)];
  return tf.tidy(() => {
    let x = tf.image.cropAndResize(img.toFloat().expandDims(0), boxes, boxes.map(() => 0), [PILL.INPUT_SIZE, PILL.INPUT_SIZE]);
    if (augment) {
      const views = tf.unstack(x).map((v, i) => {
        let t = i % 2 ? tf.reverse(v, 1) : v; // mirror
        for (let k = 0; k < i % 4; k++) t = tf.reverse(tf.transpose(t, [1, 0, 2]), 1); // rotate 90°
        return t.mul(0.85 + rng() * 0.3).clipByValue(0, 255); // brightness
      });
      x = tf.stack(views);
    }
    const feats = extractor.predict(x.div(127.5).sub(1)).mean([1, 2]).arraySync();
    return feats.map(l2normalize);
  });
}

const pct = (v) => `${Math.round(v * 100)}%`;

try {
  const tf = await getTf();
  if (!existsSync(join(MODEL_DIR, 'model.json'))) throw new Error('MobileNet is missing. Run npm run vision-assets first.');
  const xml = (await cached(`${BASE}/images/images.xml`, join(RAW, 'images1.xml'))).toString('latin1');
  const set = choosePillCheckSet(parseNlmXml(xml), { taught: 8, unknown: 8, maxBytes: 1_500_000 });
  console.log(`Teaching ${set.taught.length} products, ${set.unknown.length} more as unknown pills (${SOURCE}).`);
  const extractor = await loadExtractor(tf);
  const rng = mulberry32(11);
  const photo = async (f) => {
    const img = decode(tf, await cached(`${BASE}/images/${encodeURIComponent(f.file)}`, join(RAW, f.file)));
    return img;
  };

  const samples = [];
  const tests = [];
  for (const [k, p] of set.taught.entries()) {
    const [teach, test] = await Promise.all(p.photos.map(photo));
    samples.push({ medicineId: k + 1, name: p.name, embeddings: embedViews(tf, extractor, teach, true, rng) });
    tests.push({ medicineId: k + 1, e: embedViews(tf, extractor, test, false, rng)[0] });
    tf.dispose([teach, test]);
    console.log(`  taught ${p.name}`);
  }
  const unknowns = [];
  for (const p of set.unknown) {
    for (const f of p.photos) {
      const img = await photo(f);
      unknowns.push(embedViews(tf, extractor, img, false, rng)[0]);
      img.dispose();
    }
  }

  const head = await trainPillHead(tf, samples);
  const decide = (e) => classifyEmbedding(tf, head, samples, e);
  const correct = tests.filter((t) => { const r = decide(t.e); return r.status === 'match' && r.medicineId === t.medicineId; }).length;
  const rejected = unknowns.filter((e) => decide(e).status !== 'match').length;

  // Calibration: how the similarity threshold trades known pills accepted against unknown pills rejected.
  const best = (e) => Math.max(...samples.flatMap((s) => s.embeddings.map((x) => cosine(e, x))));
  const sweep = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9].map((t) => ({
    similarityMin: t,
    knownAccepted: tests.filter((x) => best(x.e) >= t).length / tests.length,
    unknownRejected: unknowns.filter((e) => best(e) < t).length / unknowns.length,
  }));

  const report = {
    createdAt: new Date().toISOString(),
    backend: getTfBackendName(),
    source: SOURCE,
    method: 'one photo per product taught (12 augmented views), a second independent photo tested',
    products: set.taught.map((p) => ({ name: p.name, photos: 2 })),
    accuracy: correct / tests.length,
    n: tests.length,
    unknownRejected: rejected / unknowns.length,
    unknownN: unknowns.length,
    similarityMin: PILL.SIMILARITY_MIN,
    confidenceMin: PILL.CONFIDENCE_MIN,
    sweep,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`\nCorrect on new photos: ${correct}/${tests.length} (${pct(report.accuracy)})`);
  console.log(`Unknown pills rejected: ${rejected}/${unknowns.length} (${pct(report.unknownRejected)})`);
  console.log('Similarity threshold sweep:');
  for (const s of sweep) console.log(`  ${s.similarityMin.toFixed(2)}  known accepted ${pct(s.knownAccepted)}  unknown rejected ${pct(s.unknownRejected)}`);
  console.log(`Wrote ${OUT}`);
} catch (err) {
  // Optional extra: never break setup when NLM can't be reached.
  console.warn(`Pill check skipped: ${err.message}`);
}
