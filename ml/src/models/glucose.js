import { chronoSplit, pick } from '../split.js';
import { fitNormalizer, applyNormalizer } from '../normalize.js';
import { confusionMatrix, perClass, accuracy, macroF1 } from '../metrics.js';
import { SEQ_LEN, CLASSES } from '../features/glucose.js';

export const GLUCOSE_LR = 0.005;
const SEQ_DIM = 7;

/** dense: a feed-forward net on the summary features. lstm: adds a recurrent layer over the last 6 readings. */
export function buildGlucoseModel(tf, { kind, nFeatures, lr = GLUCOSE_LR }) {
  let model;
  if (kind === 'lstm') {
    const seqIn = tf.input({ shape: [SEQ_LEN, SEQ_DIM], name: 'readings' });
    const xIn = tf.input({ shape: [nFeatures], name: 'context' });
    const a = tf.layers.lstm({ units: 16 }).apply(seqIn);
    const b = tf.layers.dense({ units: 16, activation: 'relu' }).apply(xIn);
    const h = tf.layers.dense({ units: 16, activation: 'relu' }).apply(tf.layers.concatenate().apply([a, b]));
    const out = tf.layers.dense({ units: 3, activation: 'softmax' }).apply(h);
    model = tf.model({ inputs: [seqIn, xIn], outputs: out });
  } else {
    model = tf.sequential({
      layers: [
        tf.layers.dense({ units: 32, activation: 'relu', inputShape: [nFeatures] }),
        tf.layers.dropout({ rate: 0.2 }),
        tf.layers.dense({ units: 16, activation: 'relu' }),
        tf.layers.dense({ units: 3, activation: 'softmax' }),
      ],
    });
  }
  model.compile({ optimizer: tf.train.adam(lr), loss: 'categoricalCrossentropy' });
  return model;
}

function inputs(tf, kind, norm, X, seq) {
  const x = tf.tensor2d(applyNormalizer(norm, X));
  return kind === 'lstm' ? [tf.tensor3d(seq), x] : x;
}

export function predictGlucose(tf, model, norm, kind, { X, seq }) {
  if (!X.length) return [];
  const probs = tf.tidy(() => model.predict(inputs(tf, kind, norm, X, seq)).arraySync());
  return probs.map(([low, normal, high]) => ({ low, normal, high }));
}

const argmax = (p) => CLASSES.reduce((best, c, i) => (p[c] > p[CLASSES[best]] ? i : best), 0);

export function evaluateGlucose(tf, model, norm, kind, X, seq, y) {
  const pred = predictGlucose(tf, model, norm, kind, { X, seq }).map(argmax);
  const cm = confusionMatrix(y, pred, 3);
  return { accuracy: accuracy(cm), macroF1: macroF1(cm), perClass: perClass(cm), cm, n: y.length };
}

/** Train on the oldest 70 % with class weights (lows are rare), early-stop on the next 15 %, test on the newest 15 %. */
export async function trainGlucose(tf, { X, seq, y }, { kind = 'dense', epochs = 40, norm, initialModel, lr, classWeights = true, split } = {}) {
  const s = split || chronoSplit(y.length);
  const Xtr = pick(X, s.train);
  const ytr = pick(y, s.train);
  const nrm = norm || fitNormalizer(Xtr);
  const model = buildGlucoseModel(tf, { kind, nFeatures: X[0].length, lr: lr ?? GLUCOSE_LR });
  if (initialModel) model.setWeights(initialModel.getWeights().map((w) => w.clone()));
  const counts = [0, 1, 2].map((c) => ytr.filter((v) => v === c).length);
  const classWeight = classWeights
    ? Object.fromEntries(counts.map((n, c) => [c, n ? Math.min(8, ytr.length / (3 * n)) : 1]))
    : undefined;
  const oneHot = (ys) => ys.map((v) => [0, 1, 2].map((c) => (c === v ? 1 : 0)));
  const vIdx = s.val.length ? s.val : s.train.slice(-1);
  const xs = inputs(tf, kind, nrm, Xtr, pick(seq, s.train));
  const ys = tf.tensor2d(oneHot(ytr));
  const vx = inputs(tf, kind, nrm, pick(X, vIdx), pick(seq, vIdx));
  const vy = tf.tensor2d(oneHot(pick(y, vIdx)));
  const fit = await model.fit(xs, ys, {
    epochs, batchSize: 64, shuffle: true, classWeight, validationData: [vx, vy], verbose: 0,
    callbacks: [tf.callbacks.earlyStopping({ monitor: 'val_loss', patience: 5 })],
  });
  tf.dispose([xs, ys, vx, vy].flat());
  const majority = counts.indexOf(Math.max(...counts));
  const yTest = pick(y, s.test);
  const baseCm = confusionMatrix(yTest, yTest.map(() => majority), 3);
  return {
    model, norm: nrm, kind,
    history: { loss: fit.history.loss.map(Number), valLoss: fit.history.val_loss.map(Number) },
    metrics: {
      val: s.val.length ? evaluateGlucose(tf, model, nrm, kind, pick(X, s.val), pick(seq, s.val), pick(y, s.val)) : null,
      test: evaluateGlucose(tf, model, nrm, kind, pick(X, s.test), pick(seq, s.test), yTest),
      majorityBaseline: { class: CLASSES[majority], accuracy: accuracy(baseCm), macroF1: macroF1(baseCm) },
      classCounts: counts,
    },
  };
}
