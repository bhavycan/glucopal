import { LABELLED, local } from './history.js';
import { missedDoseRows } from './features/missed.js';
import { glucoseRows } from './features/glucose.js';
import { chronoSplit, pick, combineRows } from './split.js';
import { trainMissed, evaluateMissed, MISSED_LR } from './models/missed.js';
import { trainGlucose, evaluateGlucose, GLUCOSE_LR } from './models/glucose.js';

export const PERSONAL_MIN_DAYS = 14;
export const FINE_TUNE_EPOCHS = 15;
const MIN_GLUCOSE_ROWS = 30;

/** Distinct local days with at least one answered dose. */
export function labelledDays(history) {
  const days = new Set();
  for (const d of history.doses) if (LABELLED.has(d.status)) days.add(local(d.scheduledAt, history.user.timezone).toISODate());
  return days.size;
}

/**
 * Keep the personal model only if it scores strictly better on the user's newest data, and only when that
 * test slice can tell the models apart (otherwise both score the same by default, e.g. AUC 0.5).
 */
export const chooseModel = (generalScore, personalScore, { comparable = true } = {}) =>
  (comparable && personalScore > generalScore ? 'personal' : 'general');

const MIN_PER_CLASS = 3;
const classCount = (ys, c) => ys.filter((y) => y === c).length;

/**
 * Transfer learning per user: start from the general model's weights and fine-tune on this user's
 * oldest 85 % (same learning rate, at most 15 epochs: a user has few rows, so a smaller rate barely moves the weights). Both models are scored on the user's newest 15 %.
 */
export async function personalize(tf, { general, history, extraGlucose = null }) {
  const daysOfData = labelledDays(history);
  if (daysOfData < PERSONAL_MIN_DAYS || !general?.missed) return { coldStart: true, daysOfData };
  const out = { coldStart: false, daysOfData };

  const mRows = missedDoseRows(history);
  const ms = chronoSplit(mRows.y.length);
  const g = general.missed;
  const generalM = evaluateMissed(tf, g.model, g.norm, pick(mRows.X, ms.test), pick(mRows.y, ms.test));
  const p = await trainMissed(tf, mRows, { kind: g.kind, initialModel: g.model, norm: g.norm, lr: MISSED_LR, epochs: FINE_TUNE_EPOCHS, split: ms });
  const mTest = pick(mRows.y, ms.test);
  const mComparable = classCount(mTest, 0) >= MIN_PER_CLASS && classCount(mTest, 1) >= MIN_PER_CLASS;
  const chosenM = chooseModel(generalM.auc, p.metrics.test.auc, { comparable: mComparable });
  out.missed = {
    chosen: chosenM, kind: g.kind, norm: g.norm,
    ...(mComparable ? {} : { reason: 'not enough missed and taken doses in your recent data to compare yet' }),
    model: chosenM === 'personal' ? p.model : g.model,
    history: p.history,
    metrics: { general: generalM, personal: p.metrics.test },
  };

  const gl = general.glucose;
  // extraGlucose: rows labelled by the user's own feedback ("did this happen?") when no reading confirmed it.
  const gRows = extraGlucose?.y?.length ? combineRows([glucoseRows(history), extraGlucose], (m) => m.at) : glucoseRows(history);
  if (gl && gRows.y.length >= MIN_GLUCOSE_ROWS) {
    const gs = chronoSplit(gRows.y.length);
    const generalG = evaluateGlucose(tf, gl.model, gl.norm, gl.kind, pick(gRows.X, gs.test), pick(gRows.seq, gs.test), pick(gRows.y, gs.test));
    const pg = await trainGlucose(tf, gRows, { kind: gl.kind, initialModel: gl.model, norm: gl.norm, lr: GLUCOSE_LR, epochs: FINE_TUNE_EPOCHS, split: gs });
    const gTest = pick(gRows.y, gs.test);
    const gComparable = [0, 1, 2].filter((c) => classCount(gTest, c) > 0).length >= 2;
    const chosenG = chooseModel(generalG.macroF1, pg.metrics.test.macroF1, { comparable: gComparable });
    out.glucose = {
      chosen: chosenG, kind: gl.kind, norm: gl.norm,
      ...(gComparable ? {} : { reason: 'not enough variety in your recent readings to compare yet' }),
      model: chosenG === 'personal' ? pg.model : gl.model,
      history: pg.history,
      metrics: { general: generalG, personal: pg.metrics.test },
    };
  } else if (gl) {
    out.glucose = { chosen: 'general', kind: gl.kind, norm: gl.norm, model: gl.model, metrics: { general: null, personal: null }, reason: 'not enough readings yet' };
  }
  return out;
}
