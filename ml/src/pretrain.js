import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getTf, getTfBackendName } from './tf.js';
import { saveModel } from './modelStore.js';
import { virtualCohort } from './cohort.js';
import { loadUciDir } from './data/uci.js';
import { parsePima } from './data/pima.js';
import { missedDoseRows, MISSED_FEATURES } from './features/missed.js';
import { glucoseRows, GLUCOSE_FEATURES } from './features/glucose.js';
import { combineRows, chronoSplit, pick } from './split.js';
import { trainMissed, predictProba } from './models/missed.js';
import { trainGlucose } from './models/glucose.js';
import { permutationImportance } from './importance.js';
import { rocAuc } from './metrics.js';
import { mulberry32 } from './sim/random.js';

const UCI_CITATION = 'Kahn, M. Diabetes [Dataset]. UCI Machine Learning Repository, https://doi.org/10.24432/C5T59G (CC BY 4.0)';
const PIMA_CITATION = 'Pima Indians Diabetes, National Institute of Diabetes and Digestive and Kidney Diseases (via UCI / Kaggle)';

const summary = (r) => ({ ...r.metrics.test, history: r.history, val: r.metrics.val });

/** Classic warm-up: logistic regression on the Pima dataset (diagnosis from 8 clinical measurements). */
async function pimaWarmup(tf, path, epochs) {
  if (!existsSync(path)) return null;
  const { X, y, featureNames } = parsePima(readFileSync(path, 'utf8'));
  if (y.length < 10) return null;
  // Pima rows have no time order; shuffle once with a fixed seed so the split is fair.
  const rng = mulberry32(7);
  const idx = X.map((_, i) => i).sort(() => rng() - 0.5);
  const Xs = pick(X, idx);
  const ys = pick(y, idx);
  const r = await trainMissed(tf, { X: Xs, y: ys }, { kind: 'logistic', epochs: Math.max(epochs, 60) });
  const [kernel] = r.model.layers[0].getWeights();
  const w = Array.from(kernel.dataSync());
  return {
    rows: y.length,
    auc: r.metrics.test.auc,
    accuracy: r.metrics.test.accuracy,
    history: r.history,
    weights: featureNames.map((feature, i) => ({ feature, weight: w[i] })),
  };
}

export async function runPretrain({ outDir, rawDir, cohortSize = 40, days = 90, quick = false, log = () => {} }) {
  const tf = await getTf();
  const epochs = quick ? 5 : 40;
  const uci = loadUciDir(join(rawDir, 'uci-diabetes'));
  const cohort = virtualCohort({ n: cohortSize, days });
  log(`Data: ${cohort.length} simulated patients, ${uci.length} UCI patients`);

  // Missed doses: only the simulated cohort has missed doses (UCI records taken insulin only).
  const mRows = combineRows(cohort.map(missedDoseRows));
  const cands = {};
  for (const kind of ['logistic', 'mlp']) {
    log(`Training missed-dose ${kind}…`);
    cands[kind] = await trainMissed(tf, mRows, { kind, epochs });
  }
  const mChosen = (cands.mlp.metrics.val?.auc ?? 0) > (cands.logistic.metrics.val?.auc ?? 0) ? 'mlp' : 'logistic';
  const best = cands[mChosen];
  const s = chronoSplit(mRows.y.length);
  const Xt = pick(mRows.X, s.test);
  const yt = pick(mRows.y, s.test);
  const importance = permutationImportance((X, y) => rocAuc(y, predictProba(tf, best.model, best.norm, X)), Xt, yt, MISSED_FEATURES, { repeats: quick ? 1 : 3 });

  // Glucose: simulated cohort + real UCI readings.
  const gRows = combineRows([...cohort, ...uci].map(glucoseRows), (m) => m.at);
  const gc = {};
  for (const kind of ['dense', 'lstm']) {
    log(`Training glucose ${kind}…`);
    gc[kind] = await trainGlucose(tf, gRows, { kind, epochs });
  }
  const gChosen = (gc.lstm.metrics.val?.macroF1 ?? 0) > (gc.dense.metrics.val?.macroF1 ?? 0) ? 'lstm' : 'dense';

  log('Training Pima warm-up…');
  const pima = await pimaWarmup(tf, join(rawDir, 'pima.csv'), epochs);

  const trainedAt = new Date().toISOString();
  await saveModel(best.model, join(outDir, 'general', 'missed'), { kind: mChosen, norm: best.norm, features: MISSED_FEATURES, trainedAt });
  await saveModel(gc[gChosen].model, join(outDir, 'general', 'glucose'), { kind: gChosen, norm: gc[gChosen].norm, features: GLUCOSE_FEATURES, trainedAt });

  const uciRows = uci.reduce((n, h) => n + h.glucose.length + h.doses.length, 0);
  const report = {
    createdAt: trainedAt,
    backend: getTfBackendName(),
    datasets: [
      { name: 'UCI Diabetes (Kahn)', kind: 'external', rows: uciRows, patients: uci.length, used: uci.length > 0, usedFor: 'glucose model', citation: UCI_CITATION },
      { name: 'Pima Indians Diabetes', kind: 'external', rows: pima?.rows ?? 0, patients: pima?.rows ?? 0, used: !!pima, usedFor: 'warm-up logistic regression', citation: PIMA_CITATION },
      { name: 'GlucoPal virtual patients', kind: 'simulated', rows: mRows.y.length + gRows.y.length, patients: cohort.length, used: true, usedFor: 'both models', citation: 'GlucoPal simulator (ml/src/sim/patient.js)' },
    ],
    missed: {
      chosen: mChosen,
      candidates: { logistic: summary(cands.logistic), mlp: summary(cands.mlp) },
      importance,
      features: MISSED_FEATURES,
      rows: mRows.y.length,
      positiveRate: mRows.y.filter(Boolean).length / mRows.y.length,
    },
    glucose: {
      chosen: gChosen,
      candidates: { dense: summary(gc.dense), lstm: summary(gc.lstm) },
      majorityBaseline: gc[gChosen].metrics.majorityBaseline,
      classCounts: gc[gChosen].metrics.classCounts,
      features: GLUCOSE_FEATURES,
      rows: gRows.y.length,
    },
    pima,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}

