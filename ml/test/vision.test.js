import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getTf } from '../src/tf.js';
import { mulberry32 } from '../src/sim/random.js';
import { PILL, l2normalize, cosine, trainPillHead, classifyEmbedding, holdoutAccuracy, truncate, embedPixels } from '../src/vision/index.js';

const D = PILL.EMBED_DIM;
const rng = mulberry32(42);
const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());
const randomUnit = () => l2normalize(Array.from({ length: D }, gauss));
const mix = (a, wa, b, wb) => l2normalize(a.map((v, i) => wa * v + wb * b[i]));
const noisy = (c, size = 0.15) => {
  const n = Array.from({ length: D }, gauss);
  const norm = Math.hypot(...n);
  return l2normalize(c.map((v, i) => v + (size * n[i]) / norm));
};

// A and B are close (cosine 0.75): halfway between them the model must be unsure. C is far from both.
const A = randomUnit();
const orth = (() => { const r = randomUnit(); const d = cosine(r, A); return l2normalize(r.map((v, i) => v - d * A[i])); })();
const B = mix(A, 0.75, orth, Math.sqrt(1 - 0.75 ** 2));
const C = randomUnit();
const samplesOf = (id, centre, n = 12) => ({ medicineId: id, embeddings: Array.from({ length: n }, () => noisy(centre)) });
const three = [samplesOf(1, A), samplesOf(2, B), samplesOf(3, C)];

let tf;
beforeAll(async () => { tf = await getTf(); });

describe('pill head (transfer-learning classifier on embeddings)', () => {
  it('matches a new photo of a taught pill with high confidence', async () => {
    const head = await trainPillHead(tf, three);
    const r = classifyEmbedding(tf, head, three, noisy(B));
    expect(r.status).toBe('match');
    expect(r.medicineId).toBe(2);
    expect(r.confidence).toBeGreaterThanOrEqual(PILL.CONFIDENCE_MIN);
    expect(r.ranked[0].medicineId).toBe(2);
    expect(r.ranked).toHaveLength(3);
  });

  it('calls an object unlike every taught pill unknown', async () => {
    const head = await trainPillHead(tf, three);
    const r = classifyEmbedding(tf, head, three, randomUnit());
    expect(r.status).toBe('unknown');
    expect(r.medicineId).toBeNull();
    expect(r.similarity).toBeLessThan(PILL.SIMILARITY_MIN);
  });

  it('is unsure halfway between two similar pills', async () => {
    const head = await trainPillHead(tf, three);
    const r = classifyEmbedding(tf, head, three, mix(A, 1, B, 1));
    expect(r.similarity).toBeGreaterThanOrEqual(PILL.SIMILARITY_MIN);
    expect(r.status).toBe('unsure');
  });

  it('with one taught medicine, decides by similarity alone', async () => {
    const one = [samplesOf(7, A)];
    const head = await trainPillHead(tf, one);
    expect(head.model).toBeNull();
    const near = classifyEmbedding(tf, head, one, noisy(A));
    expect(near).toMatchObject({ status: 'match', medicineId: 7, confidence: 1 });
    expect(classifyEmbedding(tf, head, one, randomUnit()).status).toBe('unknown');
  });

  it('is untrained with no taught pills', async () => {
    const head = await trainPillHead(tf, []);
    expect(classifyEmbedding(tf, head, [], randomUnit())).toMatchObject({ status: 'untrained', medicineId: null });
  });

  it('measures accuracy on held-out photos (last 20% of each pill)', async () => {
    expect(await holdoutAccuracy(tf, [samplesOf(1, A), samplesOf(2, C), samplesOf(3, randomUnit())])).toEqual({ accuracy: 1, n: 9 });
  });
});

const MODEL_DIR = fileURLToPath(new URL('../../client/public/models/mobilenet_v1_0.50_224/', import.meta.url));
const hasModel = existsSync(`${MODEL_DIR}model.json`);

describe('MobileNet feature extractor', () => {
  it.skipIf(!hasModel)('turns an image into a 512-number unit vector', async () => {
    const json = JSON.parse(readFileSync(`${MODEL_DIR}model.json`, 'utf8'));
    const weightSpecs = json.weightsManifest.flatMap((g) => g.weights);
    const buffers = json.weightsManifest.flatMap((g) => g.paths.map((p) => readFileSync(MODEL_DIR + p)));
    const all = Buffer.concat(buffers);
    const weightData = all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
    const full = await tf.loadLayersModel(tf.io.fromMemory({ modelTopology: json.modelTopology, weightSpecs, weightData }));
    const extractor = truncate(tf, full);
    const pixels = tf.randomUniform([200, 300, 3], 0, 255, 'int32');
    const v = embedPixels(tf, extractor, pixels);
    expect(v).toHaveLength(D);
    expect(Math.hypot(...v)).toBeCloseTo(1, 4);
  }, 60_000);
});
