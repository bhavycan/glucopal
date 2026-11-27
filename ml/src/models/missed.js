import { chronoSplit, pick } from '../split.js';
import { fitNormalizer, applyNormalizer } from '../normalize.js';
import { confusionMatrix, perClass, accuracy, rocAuc } from '../metrics.js';

export const MISSED_LR = 0.01;

/** Logistic regression (one sigmoid neuron) or a small multi-layer perceptron. */
export function buildMissedModel(tf, { kind, nFeatures, lr = MISSED_LR }) {
  const model = tf.sequential();
  if (kind === 'mlp') {
    model.add(tf.layers.dense({ units: 16, activation: 'relu', inputShape: [nFeatures] }));
    model.add(tf.layers.dropout({ rate: 0.2 }));
    model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }));
  } else {
    model.add(tf.layers.dense({ units: 1, activation: 'sigmoid', inputShape: [nFeatures] }));
  }
  model.compile({ optimizer: tf.train.adam(lr), loss: 'binaryCrossentropy' });
  return model;
}

export function predictProba(tf, model, norm, X) {
  if (!X.length) return [];
  return tf.tidy(() => Array.from(model.predict(tf.tensor2d(applyNormalizer(norm, X))).dataSync()));
}

export function evaluateMissed(tf, model, norm, X, y) {
  const p = predictProba(tf, model, norm, X);
  const cm = confusionMatrix(y, p.map((v) => (v >= 0.5 ? 1 : 0)), 2);
  return { auc: rocAuc(y, p), accuracy: accuracy(cm), perClass: perClass(cm), cm, n: y.length };
}

/**
 * Train on the oldest 70 %, early-stop on the next 15 %, report on the newest 15 %.
 * `initialModel` + lower `lr` = fine-tuning (personalisation); `norm` keeps a fixed scaling.
 */
export async function trainMissed(tf, { X, y }, { kind = 'logistic', epochs = 40, norm, initialModel, lr, split } = {}) {
  const s = split || chronoSplit(y.length);
  const Xtr = pick(X, s.train);
  const ytr = pick(y, s.train);
  const nrm = norm || fitNormalizer(Xtr);
  const model = buildMissedModel(tf, { kind, nFeatures: X[0].length, lr: lr ?? MISSED_LR });
  if (initialModel) model.setWeights(initialModel.getWeights().map((w) => w.clone()));
  const pos = ytr.filter((v) => v === 1).length;
  const neg = ytr.length - pos;
  const classWeight = { 0: 1, 1: pos ? Math.min(5, neg / pos) : 1 };
  const xs = tf.tensor2d(applyNormalizer(nrm, Xtr));
  const ys = tf.tensor2d(ytr.map((v) => [v]));
  const valX = tf.tensor2d(applyNormalizer(nrm, s.val.length ? pick(X, s.val) : Xtr.slice(-1)));
  const valY = tf.tensor2d((s.val.length ? pick(y, s.val) : ytr.slice(-1)).map((v) => [v]));
  const fit = await model.fit(xs, ys, {
    epochs,
    batchSize: 64,
    shuffle: true,
    classWeight,
    validationData: [valX, valY],
    verbose: 0,
    callbacks: [tf.callbacks.earlyStopping({ monitor: 'val_loss', patience: 5 })],
  });
  tf.dispose([xs, ys, valX, valY]);
  const history = { loss: fit.history.loss.map(Number), valLoss: fit.history.val_loss.map(Number) };
  const metrics = {
    val: s.val.length ? evaluateMissed(tf, model, nrm, pick(X, s.val), pick(y, s.val)) : null,
    test: evaluateMissed(tf, model, nrm, pick(X, s.test), pick(y, s.test)),
    baselineRate: ytr.length ? pos / ytr.length : 0,
  };
  return { model, norm: nrm, history, metrics, kind };
}
