import { rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import { getTf, personalize, saveModel, glucoseFeatures, CLASSES } from '@glucopal/ml';
import { HttpError } from '../errors.js';
import { loadHistory } from './history.js';
import { resolveOutcomes } from './outcomes.js';

const running = new Set();

/** Glucose rows labelled only by the user's "did this happen?" answer (no reading in the window). */
function feedbackRows(db, userId, history) {
  const rows = db.prepare(
    "SELECT made_at, label, feedback FROM predictions WHERE user_id = ? AND kind = 'glucose' AND feedback IS NOT NULL AND outcome IS NULL AND label IN ('low','high')",
  ).all(userId);
  const out = { X: [], seq: [], y: [], meta: [] };
  for (const r of rows) {
    if (!history.glucose.some((g) => g.measuredAt <= r.made_at)) continue;
    const { x, seq } = glucoseFeatures(history, r.made_at);
    out.X.push(x);
    out.seq.push(seq);
    out.y.push(r.feedback === 'happened' ? CLASSES.indexOf(r.label) : 1); // "didn't happen" → it stayed normal
    out.meta.push({ at: r.made_at, fromFeedback: true });
  }
  return out;
}

function feedbackScore(db, userId) {
  const r = db.prepare(
    "SELECT COUNT(*) AS rated, SUM(feedback = 'happened') AS correct FROM predictions WHERE user_id = ? AND feedback IS NOT NULL",
  ).get(userId);
  return { rated: r.rated, correct: r.correct || 0 };
}

const metricsOnly = (part) => part && { chosen: part.chosen, kind: part.kind, metrics: part.metrics, history: part.history, reason: part.reason };

/** Fine-tune this user's models from the general ones and save them (one run per user at a time). */
export async function retrainUser(db, registry, userId) {
  if (running.has(userId)) throw new HttpError(409, 'Already retraining');
  running.add(userId);
  try {
    const general = await registry.general();
    if (!general) throw new HttpError(503, 'No trained models yet. Run `npm run pretrain` first.');
    resolveOutcomes(db, DateTime.utc());
    const history = loadHistory(db, userId);
    const tf = await getTf();
    const result = await personalize(tf, { general, history, extraGlucose: feedbackRows(db, userId, history) });
    const dir = registry.userDir(userId);
    mkdirSync(dir, { recursive: true });
    for (const kind of ['missed', 'glucose']) {
      const part = result[kind];
      const target = join(dir, kind);
      if (part?.chosen === 'personal') {
        await saveModel(part.model, target, { kind: part.kind, norm: part.norm, personal: true, trainedAt: new Date().toISOString() });
      } else {
        rmSync(target, { recursive: true, force: true });
      }
    }
    const report = {
      trainedAt: new Date().toISOString(),
      coldStart: result.coldStart,
      daysOfData: result.daysOfData,
      missed: metricsOnly(result.missed),
      glucose: metricsOnly(result.glucose),
      feedback: feedbackScore(db, userId),
    };
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
    registry.invalidate(userId);
    return {
      coldStart: result.coldStart,
      daysOfData: result.daysOfData,
      chosen: { missed: result.missed?.chosen || 'general', glucose: result.glucose?.chosen || 'general' },
      report,
    };
  } finally {
    running.delete(userId);
  }
}

export const isRetraining = (userId) => running.has(userId);
