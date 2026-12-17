/*
 * Glucose digital twin: a deterministic version of the patient simulator's physiology, run forward
 * from the user's last reading so they can ask "what if I eat this / walk / skip a tablet?".
 *
 *   target  = baseline + uncovered * (1 - coverage) - exercise effect
 *   glucose += pull * (target - glucose) + carbs absorbed - rapid insulin acting - sulfonylurea without food
 *
 * Coverage (how well basal medicine is working) is replayed from the user's real dose history, so a
 * missed tablet last night shows up as a higher curve today. The physiology parameters can also be
 * calibrated to the user's own readings (fitTwin), which is a small least-squares fit.
 */
import { SULFONYLUREA, ms } from './history.js';

export const TWIN_STEP_MIN = 15;
export const TWIN_LOW = 70;
export const TWIN_HIGH = 180;

export const TWIN_PHYS = Object.freeze({
  type2: { baseline: 95, uncovered: 85, pull: 0.1, carbRise: 1.3, decay: 0.986 },
  type1: { baseline: 95, uncovered: 160, pull: 0.06, carbRise: 2.4, decay: 0.992 },
});

const ABSORB_MIN = 150;
const RAPID_MIN = 180;
const SULF_MIN = 480;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** True when this medicine is basal cover: a tablet / capsule, or long-acting insulin. */
const isBasal = (med) => med && (med.form !== 'insulin' || med.insulinType === 'long');

/**
 * Basal coverage (0..1) at `atISO`, replayed from the last 48 h of real doses with the simulator's
 * decay-and-jump rule. Starts at 0.8 two days back, the simulator's own starting point.
 */
export function coverageAt(history, atISO, diabetesType = history.user.diabetesType) {
  const phys = TWIN_PHYS[diabetesType] || TWIN_PHYS.type2;
  const t = ms(atISO);
  const from = t - 48 * 3600 * 1000;
  const meds = new Map(history.medicines.map((m) => [m.id, m]));
  const takes = history.doses
    .filter((d) => (d.status === 'taken' || d.status === 'taken_late') && isBasal(meds.get(d.medicineId)))
    .map((d) => ({ at: ms(d.respondedAt || d.scheduledAt), insulin: meds.get(d.medicineId).form === 'insulin' }))
    .filter((d) => d.at >= from && d.at <= t)
    .sort((a, b) => a.at - b.at);
  let coverage = 0.8;
  let clock = from;
  for (const take of takes) {
    coverage *= phys.decay ** ((take.at - clock) / (TWIN_STEP_MIN * 60000));
    coverage = Math.min(1, coverage + (take.insulin ? 0.9 : 0.55));
    clock = take.at;
  }
  coverage *= phys.decay ** ((t - clock) / (TWIN_STEP_MIN * 60000));
  return clamp(coverage, 0, 1);
}

/**
 * Run the twin forward.
 * scenario: {
 *   meal:      { atMin, carbs }         // grams of carbohydrate, minutes from now
 *   exercise:  { atMin, minutes }
 *   rapid:     { atMin, units }         // mealtime insulin (type 1)
 *   basal:     { atMin } | null         // take the next tablet / long insulin at atMin
 *   sulfonylurea: { atMin } | null      // e.g. glimepiride taken at atMin
 * }
 * Returns 15-minute points and a summary.
 */
export function simulateTwin({ diabetesType = 'type2', startG = 130, coverage = 0.8, hours = 6, scenario = {}, phys: physOverride } = {}) {
  const phys = { ...(TWIN_PHYS[diabetesType] || TWIN_PHYS.type2), ...physOverride };
  const steps = Math.round((hours * 60) / TWIN_STEP_MIN);
  const { meal, exercise, rapid, basal, sulfonylurea } = scenario;
  let g = startG;
  let cov = coverage;
  const points = [{ min: 0, mgDl: Math.round(g) }];
  for (let s = 0; s < steps; s++) {
    const m = s * TWIN_STEP_MIN;
    cov *= phys.decay;
    if (basal && m <= basal.atMin && basal.atMin < m + TWIN_STEP_MIN) {
      cov = Math.min(1, cov + (diabetesType === 'type1' ? 0.9 : 0.55));
    }
    let carbsNow = 0;
    let fed = false;
    if (meal && meal.carbs > 0) {
      const since = m - meal.atMin;
      if (since >= 0 && since < ABSORB_MIN) carbsNow = (meal.carbs * phys.carbRise) / (ABSORB_MIN / TWIN_STEP_MIN);
      if (since >= -60 && since < 240) fed = true;
    }
    let insulin = 0;
    if (rapid && rapid.units > 0) {
      const since = m - rapid.atMin;
      if (since >= 0 && since < RAPID_MIN) insulin = (rapid.units * 30) / (RAPID_MIN / TWIN_STEP_MIN);
    }
    let sulf = 0;
    if (sulfonylurea) {
      const since = m - sulfonylurea.atMin;
      if (since >= 0 && since < SULF_MIN && !fed) sulf = 0.9 * 6;
    }
    let ex = 0;
    if (exercise && exercise.minutes > 0) {
      const since = m - exercise.atMin;
      if (since >= 0 && since < ABSORB_MIN) ex = exercise.minutes * 0.5;
    }
    const target = phys.baseline + phys.uncovered * (1 - cov) - ex;
    g += phys.pull * (target - g) + carbsNow - insulin - sulf;
    g = clamp(g, 40, 400);
    points.push({ min: m + TWIN_STEP_MIN, mgDl: Math.round(g) });
  }
  return { points, summary: summarizeCurve(points) };
}

/** Peak, lowest point, share of time in 70–180 and whether the curve leaves the range. */
export function summarizeCurve(points) {
  const vals = points.map((p) => p.mgDl);
  const inRange = vals.filter((v) => v >= TWIN_LOW && v <= TWIN_HIGH).length;
  const peak = Math.max(...vals);
  const nadir = Math.min(...vals);
  return {
    peak,
    nadir,
    end: vals.at(-1),
    timeInRange: inRange / vals.length,
    goesLow: nadir < TWIN_LOW,
    goesHigh: peak > TWIN_HIGH,
    peakAtMin: points[vals.indexOf(peak)].min,
    nadirAtMin: points[vals.indexOf(nadir)].min,
  };
}

/**
 * Calibrate the twin to this user: replay each pair of consecutive readings (≤ 6 h apart) through the
 * twin with no meal and pick the baseline offset that minimises squared error. A one-parameter
 * least-squares fit by grid search, so it is fast and easy to explain.
 */
export function fitTwin(history, { maxPairs = 120 } = {}) {
  const type = history.user.diabetesType;
  const phys = TWIN_PHYS[type] || TWIN_PHYS.type2;
  const g = history.glucose;
  const pairs = [];
  for (let i = 1; i < g.length && pairs.length < maxPairs * 3; i++) {
    const dt = (ms(g[i].measuredAt) - ms(g[i - 1].measuredAt)) / 60000;
    if (dt >= 60 && dt <= 720 && g[i - 1].context !== 'after_meal' && g[i].context !== 'after_meal') {
      pairs.push({ start: g[i - 1], end: g[i], dt });
    }
  }
  const use = pairs.slice(-maxPairs);
  if (use.length < 5) return { baselineShift: 0, pairs: use.length, rmseBefore: null, rmseAfter: null, calibrated: false };
  const withCov = use.map((p) => ({ ...p, cov: coverageAt(history, p.start.measuredAt, type) }));
  const rmse = (shift) => {
    let se = 0;
    for (const p of withCov) {
      const { points } = simulateTwin({ diabetesType: type, startG: p.start.mgDl, coverage: p.cov, hours: p.dt / 60, phys: { baseline: phys.baseline + shift } });
      se += (points.at(-1).mgDl - p.end.mgDl) ** 2;
    }
    return Math.sqrt(se / withCov.length);
  };
  const before = rmse(0);
  let best = { shift: 0, err: before };
  for (let shift = -40; shift <= 60; shift += 5) {
    const err = rmse(shift);
    if (err < best.err) best = { shift, err };
  }
  return {
    baselineShift: best.shift,
    pairs: withCov.length,
    rmseBefore: Math.round(before * 10) / 10,
    rmseAfter: Math.round(best.err * 10) / 10,
    calibrated: true,
  };
}

/** The user's medicines that matter to the twin. */
export function twinMedicines(history) {
  return {
    hasSulfonylurea: history.medicines.some((m) => SULFONYLUREA.test(m.name)),
    hasRapid: history.medicines.some((m) => m.form === 'insulin' && m.insulinType === 'rapid'),
    rapidUnits: history.medicines.find((m) => m.form === 'insulin' && m.insulinType === 'rapid')?.units ?? 6,
    hasBasal: history.medicines.some((m) => isBasal(m)),
  };
}
