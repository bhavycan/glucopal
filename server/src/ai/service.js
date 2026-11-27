import { DateTime } from 'luxon';
import {
  getTf, missedDoseFeatures, glucoseFeatures, predictProba, predictGlucose,
  labelledDays, PERSONAL_MIN_DAYS, MISSED_FEATURES, GLUCOSE_FEATURES, CLASSES, HORIZON_H,
} from '@glucopal/ml';
import { loadHistory } from './history.js';
import { applySafetyRules } from './rules.js';

export const HIGH_RISK = 0.5;
export const MEDIUM_RISK = 0.25;
export const levelOf = (p) => (p == null ? null : p >= HIGH_RISK ? 'high' : p >= MEDIUM_RISK ? 'medium' : 'low');

const f = (x, name) => x[MISSED_FEATURES.indexOf(name)];
const gf = (x, name) => x[GLUCOSE_FEATURES.indexOf(name)];

/** Plain-language reasons whose condition is true for this dose, most important feature first. */
export function doseReasons(x, importance = []) {
  const candidates = [
    ['prev_dose_missed', f(x, 'prev_dose_missed') === 1, 'You missed your last dose'],
    ['slot_miss_rate_14d', f(x, 'slot_miss_rate_14d') >= 0.3, `You missed this dose time ${Math.round(f(x, 'slot_miss_rate_14d') * 100)}% of the time in the last 2 weeks`],
    ['is_evening', f(x, 'is_evening') === 1, 'Evening doses are the ones people miss most'],
    ['is_weekend', f(x, 'is_weekend') === 1, 'Fridays and Saturdays break routines'],
    ['misses_7d', f(x, 'misses_7d') >= 2, `You missed ${f(x, 'misses_7d')} doses in the last 7 days`],
    ['late_rate_7d', f(x, 'late_rate_7d') >= 0.3, "You've been taking doses late lately"],
    ['stress', f(x, 'stress') >= 4, "You said you're stressed today"],
    ['sleep_hours', f(x, 'sleep_hours') < 6, 'You slept less than usual'],
    ['mood', f(x, 'mood') <= 2, "You said you're feeling low"],
    ['busy_day', f(x, 'busy_day') === 1, 'You said today is busy'],
  ];
  const rank = (feature) => {
    const i = importance.findIndex((r) => r.feature === feature);
    return i === -1 ? 99 : i;
  };
  const hits = candidates.filter(([, ok]) => ok).sort((a, b) => rank(a[0]) - rank(b[0])).map(([, , text]) => text);
  if (hits.length) return hits.slice(0, 2);
  const streak = f(x, 'streak_taken');
  return [streak >= 3 ? `You're on a ${streak}-dose streak` : 'Based on your recent routine'];
}

export function glucoseReasons(x, label) {
  const last = gf(x, 'last_mgdl');
  const delta = gf(x, 'delta_last');
  const all = {
    low: [
      [last < 90, `Your last reading was on the low side (${Math.round(last)} mg/dL)`],
      [delta <= -40, 'Your glucose has been falling'],
      [gf(x, 'sulfonylurea_8h') === 1 && gf(x, 'skipped_meal') === 1, 'You took a glucose-lowering tablet and skipped a meal'],
      [gf(x, 'rapid_units_4h') > 0 && gf(x, 'skipped_meal') === 1, 'Mealtime insulin without a full meal'],
      [gf(x, 'shaky') === 1, 'You reported feeling shaky'],
      [gf(x, 'exercise_minutes') >= 30, 'You exercised today'],
    ],
    high: [
      [last > 180, `Your last reading was high (${Math.round(last)} mg/dL)`],
      [delta >= 40, 'Your glucose has been rising'],
      [gf(x, 'missed_dose_6h') === 1, 'You missed a dose in the last 6 hours'],
      [gf(x, 'carbs_level') === 2, 'You had a carb-heavy day'],
      [gf(x, 'thirst') === 1, 'You reported feeling thirsty'],
    ],
    normal: [[last >= 70 && last <= 180 && Math.abs(delta) < 40, 'Your recent readings have been steady']],
  };
  const hits = all[label].filter(([ok]) => ok).map(([, t]) => t);
  return hits.length ? hits.slice(0, 2) : ['Based on your recent readings'];
}

function localDay(iso, tz) {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz).toISODate();
}

function upsertDosePrediction(db, userId, doseId, now, prob, label, reasons, horizonEnd) {
  const existing = db.prepare("SELECT id FROM predictions WHERE kind = 'dose' AND dose_id = ? AND outcome IS NULL").get(doseId);
  const args = [now, horizonEnd, JSON.stringify({ miss: prob }), label, prob == null ? 'rule' : 'model', JSON.stringify(reasons)];
  if (existing) {
    db.prepare('UPDATE predictions SET made_at = ?, horizon_end = ?, prob_json = ?, label = ?, source = ?, reasons_json = ? WHERE id = ?').run(...args, existing.id);
    return existing.id;
  }
  return db.prepare(
    "INSERT INTO predictions (user_id, kind, dose_id, made_at, horizon_end, prob_json, label, source, reasons_json) VALUES (?, 'dose', ?, ?, ?, ?, ?, ?, ?)",
  ).run(userId, doseId, ...args).lastInsertRowid;
}

function upsertGlucosePrediction(db, userId, now, g) {
  const hourStart = DateTime.fromISO(now, { zone: 'utc' }).startOf('hour').toISO();
  const existing = db.prepare("SELECT id FROM predictions WHERE kind = 'glucose' AND user_id = ? AND made_at >= ?").get(userId, hourStart);
  const horizonEnd = DateTime.fromISO(now, { zone: 'utc' }).plus({ hours: HORIZON_H }).toISO();
  const args = [now, horizonEnd, JSON.stringify(g.probs), g.label, g.source, JSON.stringify(g.reasons)];
  if (existing) {
    db.prepare('UPDATE predictions SET made_at = ?, horizon_end = ?, prob_json = ?, label = ?, source = ?, reasons_json = ? WHERE id = ?').run(...args, existing.id);
    return existing.id;
  }
  return db.prepare(
    "INSERT INTO predictions (user_id, kind, made_at, horizon_end, prob_json, label, source, reasons_json) VALUES (?, 'glucose', ?, ?, ?, ?, ?, ?)",
  ).run(userId, ...args).lastInsertRowid;
}

/** Everything the Today screen needs: per-dose miss risk and the glucose outlook, with reasons. */
export async function predictForUser(db, registry, userId, now = DateTime.utc().toISO()) {
  const history = loadHistory(db, userId);
  const tz = history.user.timezone;
  const daysOfData = labelledDays(history);
  let models = await registry.forUser(userId);
  const tf = models ? await getTf() : null;
  const importance = registry.report()?.missed?.importance || [];
  const today = localDay(now, tz);

  const pending = history.doses.filter((d) => (d.status === 'pending' || d.status === 'snoozed') && localDay(d.scheduledAt, tz) === today);
  const features = pending.map((dose) => missedDoseFeatures(history, dose));
  // The glucose model only learned from readings at most HORIZON_H hours old.
  const lastReading = history.glucose.filter((g) => g.measuredAt <= now).at(-1);
  const recentReading = lastReading && Date.parse(now) - Date.parse(lastReading.measuredAt) <= HORIZON_H * 3600 * 1000;

  // Run the models up front: a broken model file must not take the safety rules down with it.
  let missProbs = pending.map(() => null);
  let glucoseModel = null;
  if (models) {
    try {
      if (features.length) missProbs = predictProba(tf, models.missed.model, models.missed.norm, features);
      if (recentReading) {
        const { x, seq } = glucoseFeatures(history, now);
        const [probs] = predictGlucose(tf, models.glucose.model, models.glucose.norm, models.glucose.kind, { X: [x], seq: [seq] });
        const label = CLASSES.reduce((a, c) => (probs[c] > probs[a] ? c : a), 'normal');
        glucoseModel = { probs, label, reasons: glucoseReasons(x, label) };
      }
    } catch (err) {
      console.error(`Prediction model failed, using rules only: ${err.message}`);
      models = null;
      missProbs = pending.map(() => null);
      glucoseModel = null;
    }
  }

  const doses = pending.map((dose, i) => {
    const x = features[i];
    const prob = missProbs[i];
    const reasons = doseReasons(x, importance);
    const horizonEnd = DateTime.fromISO(dose.scheduledAt, { zone: 'utc' }).plus({ hours: 1 }).toISO();
    const predictionId = upsertDosePrediction(db, userId, dose.id, now, prob, levelOf(prob), reasons, horizonEnd);
    return { doseId: dose.id, prob, level: levelOf(prob), reasons, predictionId };
  });

  let glucose = null;
  const rules = applySafetyRules({ history, now });
  if (glucoseModel || rules.length) {
    const { probs = null, label = null, reasons = [] } = glucoseModel || {};
    const rule = rules[0];
    glucose = rule
      ? { probs, label: rule.label, source: 'rule', reasons: [rule.reason, ...reasons.filter((r) => r !== rule.reason)].slice(0, 3), rule: rule.id }
      : { probs, label, source: 'model', reasons };
    glucose.horizonHours = HORIZON_H;
    glucose.predictionId = upsertGlucosePrediction(db, userId, now, glucose);
  }

  return {
    coldStart: daysOfData < PERSONAL_MIN_DAYS,
    daysOfData,
    modelMissing: !models,
    personal: models ? models.chosen : null,
    doses,
    glucose,
  };
}
