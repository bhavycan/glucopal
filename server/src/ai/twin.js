import { DateTime } from 'luxon';
import {
  getTf, glucoseFeatures, missedDoseFeatures, simulateTwin, coverageAt, fitTwin, twinMedicines, TWIN_PHYS,
  explainGlucose, explainMissed, whatIfModel, candidateActions, HORIZON_H, CLASSES, SULFONYLUREA,
} from '@glucopal/ml';
import { loadHistory } from './history.js';
import { applySafetyRules } from './rules.js';

const H = 3600 * 1000;
const calibrationCache = new Map();
const round2 = (v) => Math.round(v * 100) / 100;

/** The per-user twin calibration, recomputed only when new readings arrive. */
function calibration(userId, history) {
  const key = `${userId}:${history.glucose.length}`;
  if (!calibrationCache.has(key)) {
    for (const k of calibrationCache.keys()) if (k.startsWith(`${userId}:`)) calibrationCache.delete(k);
    calibrationCache.set(key, fitTwin(history));
  }
  return calibrationCache.get(key);
}

/** Next pending basal dose (tablet or long insulin) within the horizon, minutes from now. */
function nextBasal(history, nowMs, hours) {
  const meds = new Map(history.medicines.map((m) => [m.id, m]));
  const d = history.doses.find((x) => {
    const m = meds.get(x.medicineId);
    const t = Date.parse(x.scheduledAt);
    return (x.status === 'pending' || x.status === 'snoozed') && t >= nowMs - H && t <= nowMs + hours * H
      && m && (m.form !== 'insulin' || m.insulinType === 'long');
  });
  if (!d) return null;
  const med = meds.get(d.medicineId);
  return { atMin: Math.max(0, Math.round((Date.parse(d.scheduledAt) - nowMs) / 60000)), name: med.name, sulfonylurea: SULFONYLUREA.test(med.name) };
}

/** Client scenario (flat numbers) → twin scenario, given the user's next dose. */
export function toTwinScenario(s = {}, next) {
  const out = {};
  if (s.carbs != null && s.carbs >= 0 && s.mealInMin != null) out.meal = { atMin: clampMin(s.mealInMin), carbs: Math.min(250, s.carbs) };
  if (s.exerciseMinutes > 0) out.exercise = { atMin: clampMin(s.exerciseInMin ?? 0), minutes: Math.min(120, s.exerciseMinutes) };
  if (s.rapidUnits > 0) out.rapid = { atMin: clampMin(s.rapidInMin ?? s.mealInMin ?? 0), units: Math.min(30, s.rapidUnits) };
  if (next && !s.skipNextDose) {
    out.basal = { atMin: next.atMin };
    if (next.sulfonylurea) out.sulfonylurea = { atMin: next.atMin };
  }
  if (next && s.skipNextDose) out.skipBasal = true;
  return out;
}
/** The model already assumes doses on schedule, so it only sees the user's changes. */
const forModel = (s) => { const c = { ...s }; delete c.basal; delete c.sulfonylurea; return c; };
const clampMin = (v) => Math.max(0, Math.min(360, Math.round(Number(v) || 0)));

function mergeAction(scenario, action) {
  const s = structuredClone(scenario);
  const a = action.scenario;
  if (action.id.startsWith('walk')) {
    s.exercise = { atMin: s.meal ? s.meal.atMin + 20 : 0, minutes: (s.exercise?.minutes || 0) + a.exercise.minutes };
  } else if (action.id === 'lowcarb') {
    if (!s.meal || s.meal.carbs <= 35) return null;
    s.meal = { ...s.meal, carbs: 30 };
  } else if (action.id === 'snack') {
    s.meal = { atMin: 0, carbs: (s.meal?.atMin === 0 ? s.meal.carbs : 0) + 20 };
  } else if (action.id === 'take_dose') {
    if (!s.skipBasal) return null;
    delete s.skipBasal;
    s.basal = { atMin: 0 };
  } else if (action.id === 'correction') {
    s.rapid = { atMin: 0, units: (s.rapid?.units || 0) + a.rapid.units };
  }
  return s;
}

/** Context for the twin screen plus the curve and the model's view for one scenario. */
export async function runTwin(db, registry, userId, clientScenario = {}, now = DateTime.utc()) {
  const history = loadHistory(db, userId);
  const nowMs = now.toMillis();
  const nowISO = now.toUTC().toISO();
  const type = history.user.diabetesType;
  const last = history.glucose.filter((g) => Date.parse(g.measuredAt) <= nowMs).at(-1);
  const startG = last?.mgDl ?? 130;
  const coverage = coverageAt(history, nowISO);
  const cal = calibration(userId, history);
  const phys = { baseline: TWIN_PHYS[type].baseline + (cal.baselineShift || 0) };
  const meds = twinMedicines(history);
  const next = nextBasal(history, nowMs, HORIZON_H);
  const base = { diabetesType: type, startG, coverage, hours: HORIZON_H, phys };

  const baselineScenario = toTwinScenario({}, next);
  const scenario = toTwinScenario(clientScenario, next);
  const baseline = simulateTwin({ ...base, scenario: baselineScenario });
  const projected = simulateTwin({ ...base, scenario });

  // The neural network's view of the same scenario (only with a recent reading, like on Today).
  let model = null;
  const models = await registry.forUser(userId);
  const recent = last && nowMs - Date.parse(last.measuredAt) <= HORIZON_H * H;
  let feats = null;
  let tf = null;
  if (models && recent) {
    try {
      tf = await getTf();
      feats = glucoseFeatures(history, nowISO);
      const [b, s] = whatIfModel(tf, models.glucose, feats, [{}, forModel(scenario)]);
      model = { baseline: b, scenario: s, kind: models.glucose.kind, source: models.chosen.glucose };
    } catch (err) {
      console.error(`What-if model failed: ${err.message}`);
      model = null;
    }
  }

  // Counterfactuals: which small change helps this scenario the most?
  const problem = projected.summary.goesLow || (model && model.scenario.low > 0.4) ? 'low'
    : projected.summary.goesHigh || (model && model.scenario.high > 0.4) ? 'high' : null;
  const suggestions = [];
  if (problem) {
    const actions = candidateActions({ ...meds, lastG: startG }).filter((a) => (problem === 'low' ? a.id === 'snack' : a.id !== 'snack'));
    const tried = actions.map((a) => ({ a, s: mergeAction(scenario, a) })).filter((x) => x.s);
    const probs = model && tried.length ? whatIfModel(tf, models.glucose, feats, tried.map((x) => forModel(x.s))) : [];
    tried.forEach(({ a, s }, i) => {
      const sim = simulateTwin({ ...base, scenario: s });
      const tirGain = sim.summary.timeInRange - projected.summary.timeInRange;
      const riskBefore = model ? model.scenario[problem] : null;
      const riskAfter = probs[i] ? probs[i][problem] : null;
      const riskDrop = riskBefore != null && riskAfter != null ? riskBefore - riskAfter : 0;
      const score = tirGain + riskDrop * 0.5;
      if (score > 0.02) {
        suggestions.push({
          id: a.id, text: a.text, scenario: s,
          tirBefore: round2(projected.summary.timeInRange), tirAfter: round2(sim.summary.timeInRange),
          peakAfter: sim.summary.peak, nadirAfter: sim.summary.nadir,
          riskBefore: riskBefore == null ? null : round2(riskBefore), riskAfter: riskAfter == null ? null : round2(riskAfter),
          score: round2(score),
        });
      }
    });
    suggestions.sort((x, y) => y.score - x.score);
  }

  return {
    context: {
      diabetesType: type, startG, lastReadingAt: last?.measuredAt ?? null, stale: !recent,
      coverage: round2(coverage), calibration: cal, nextDose: next, ...meds, horizonHours: HORIZON_H,
    },
    baseline, projected, model, problem, suggestions: suggestions.slice(0, 3),
  };
}

/** "Why?" for today's glucose outlook and each pending dose's miss risk. Read-only. */
export async function explainForUser(db, registry, userId, now = DateTime.utc()) {
  const history = loadHistory(db, userId);
  const nowISO = now.toUTC().toISO();
  const nowMs = now.toMillis();
  const models = await registry.forUser(userId);
  const rules = applySafetyRules({ history, now: nowISO });
  if (!models) return { glucose: null, doses: [], rules, modelMissing: true };
  const tf = await getTf();
  const last = history.glucose.filter((g) => Date.parse(g.measuredAt) <= nowMs).at(-1);
  let glucose = null;
  if (last && nowMs - Date.parse(last.measuredAt) <= HORIZON_H * H) {
    const ex = explainGlucose(tf, models.glucose, glucoseFeatures(history, nowISO));
    glucose = { ...ex, classes: CLASSES, kind: models.glucose.kind, source: models.chosen.glucose };
  }
  const tz = history.user.timezone;
  const today = now.setZone(tz).toISODate();
  const meds = new Map(history.medicines.map((m) => [m.id, m]));
  const doses = history.doses
    .filter((d) => (d.status === 'pending' || d.status === 'snoozed') && DateTime.fromISO(d.scheduledAt, { zone: 'utc' }).setZone(tz).toISODate() === today)
    .map((d) => ({ doseId: d.id, medicine: meds.get(d.medicineId)?.name, scheduledAt: d.scheduledAt, ...explainMissed(tf, models.missed, missedDoseFeatures(history, d)) }));
  return { glucose, doses, rules, modelMissing: false, method: 'occlusion' };
}
