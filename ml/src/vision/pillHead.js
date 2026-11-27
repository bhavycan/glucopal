import { PILL } from './constants.js';

export function l2normalize(v) {
  const n = Math.hypot(...v);
  return n > 0 ? v.map((x) => x / n) : v.map(() => 0);
}

/** Cosine similarity: 1 = same direction, 0 = unrelated. */
export function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const taught = (samples) => (samples || []).filter((s) => s.embeddings?.length);

/**
 * Transfer learning, last step: MobileNet stays frozen and only this small softmax layer learns,
 * from the user's own photos (one class per medicine). With fewer than 2 medicines there is
 * nothing to tell apart, so no layer is trained and similarity alone decides.
 */
export async function trainPillHead(tf, samples, { epochs = 60 } = {}) {
  const groups = taught(samples);
  const classes = groups.map((s) => s.medicineId);
  if (classes.length < 2) return { model: null, classes };
  const X = [];
  const Y = [];
  groups.forEach((s, c) => s.embeddings.forEach((e) => { X.push(e); Y.push(classes.map((_, k) => (k === c ? 1 : 0))); }));
  const model = tf.sequential({ layers: [tf.layers.dense({ units: classes.length, activation: 'softmax', inputShape: [X[0].length] })] });
  model.compile({ optimizer: tf.train.adam(0.01), loss: 'categoricalCrossentropy' });
  const xs = tf.tensor2d(X);
  const ys = tf.tensor2d(Y);
  await model.fit(xs, ys, { epochs, batchSize: 32, shuffle: true, verbose: 0 });
  tf.dispose([xs, ys]);
  return { model, classes };
}

/**
 * Decide what a photo shows. In order: nothing taught → untrained; too far from every taught photo
 * → unknown; classifier not confident → unsure; otherwise match.
 */
export function classifyEmbedding(tf, head, samples, embedding) {
  const groups = taught(samples);
  if (!groups.length) return { status: 'untrained', medicineId: null, confidence: 0, similarity: 0, ranked: [] };
  const e = l2normalize(embedding);
  let similarity = -1;
  for (const s of groups) for (const x of s.embeddings) similarity = Math.max(similarity, cosine(e, x));

  let ranked;
  if (head?.model) {
    const probs = tf.tidy(() => Array.from(head.model.predict(tf.tensor2d([e])).dataSync()));
    ranked = head.classes.map((medicineId, k) => ({ medicineId, prob: probs[k] })).sort((a, b) => b.prob - a.prob);
  } else {
    ranked = [{ medicineId: groups[0].medicineId, prob: 1 }];
  }
  const [top] = ranked;
  const base = { confidence: top.prob, similarity, ranked };
  if (similarity < PILL.SIMILARITY_MIN) return { status: 'unknown', medicineId: null, ...base };
  if (top.prob < PILL.CONFIDENCE_MIN) return { status: 'unsure', medicineId: top.medicineId, ...base };
  return { status: 'match', medicineId: top.medicineId, ...base };
}

/** Accuracy on photos the classifier never saw: the last 20 % (at least 1) of each medicine's photos. */
export async function holdoutAccuracy(tf, samples) {
  const train = [];
  const test = [];
  for (const s of taught(samples)) {
    const k = Math.max(1, Math.ceil(s.embeddings.length * 0.2));
    if (s.embeddings.length - k < 1) continue;
    train.push({ medicineId: s.medicineId, embeddings: s.embeddings.slice(0, -k) });
    for (const e of s.embeddings.slice(-k)) test.push({ medicineId: s.medicineId, e });
  }
  if (!test.length) return { accuracy: 0, n: 0 };
  const head = await trainPillHead(tf, train);
  const correct = test.filter(({ medicineId, e }) => {
    const r = classifyEmbedding(tf, head, train, e);
    return r.status === 'match' && r.medicineId === medicineId;
  }).length;
  head.model?.dispose();
  return { accuracy: correct / test.length, n: test.length };
}
