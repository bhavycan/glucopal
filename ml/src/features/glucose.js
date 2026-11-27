import { MISSED, SULFONYLUREA, ms, local, checkinAt, microAt } from '../history.js';

export const GLUCOSE_FEATURES = [
  'last_mgdl', 'mean_last3', 'delta_last', 'hours_between_last2', 'hour_sin', 'hour_cos', 'missed_dose_6h',
  'doses_taken_6h', 'rapid_units_4h', 'sulfonylurea_8h', 'carbs_level', 'skipped_meal', 'exercise_minutes',
  'shaky', 'dizzy', 'thirst', 'frequent_urination', 'is_type1',
];
export const SEQ_LEN = 6;
export const CLASSES = ['low', 'normal', 'high'];
export const LOW = 70;
export const HIGH = 180;
export const HORIZON_H = 6;
const CONTEXTS = ['fasting', 'before_meal', 'after_meal', 'bedtime', 'other'];
const H = 3600 * 1000;

export const glucoseClass = (mgDl) => (mgDl < LOW ? 0 : mgDl > HIGH ? 2 : 1);
const CARBS = { low: 0, medium: 1, high: 2 };

function sequence(readings, t) {
  const last = readings.slice(-SEQ_LEN);
  const rows = last.map((r) => {
    const oneHot = CONTEXTS.map((c) => (c === r.context ? 1 : 0));
    return [r.mgDl / 400, Math.min(1, (t - ms(r.measuredAt)) / (24 * H)), ...oneHot];
  });
  while (rows.length < SEQ_LEN) rows.unshift(Array(2 + CONTEXTS.length).fill(0));
  return rows;
}

/** Features at time `atISO` from readings strictly up to that time. */
export function glucoseFeatures(history, atISO, readingsBefore = null) {
  const t = ms(atISO);
  const readings = readingsBefore || history.glucose.filter((r) => ms(r.measuredAt) <= t);
  const vals = readings.map((r) => r.mgDl);
  const n = vals.length;
  const last = n ? vals[n - 1] : 130;
  const prev = n > 1 ? vals[n - 2] : last;
  const last3 = vals.slice(-3);
  const meds = new Map(history.medicines.map((m) => [m.id, m]));
  const inWindow = (iso, hours) => iso && ms(iso) <= t && ms(iso) >= t - hours * H;
  let missed6 = 0;
  let taken6 = 0;
  let rapid4 = 0;
  let sulf8 = 0;
  for (const d of history.doses) {
    if (ms(d.scheduledAt) > t) continue;
    if (MISSED.has(d.status) && inWindow(d.scheduledAt, 6)) missed6 = 1;
    const takenAt = d.status === 'taken' || d.status === 'taken_late' ? d.respondedAt || d.scheduledAt : null;
    if (!takenAt) continue;
    const med = meds.get(d.medicineId);
    if (inWindow(takenAt, 6)) taken6 += 1;
    if (med?.form === 'insulin' && med.insulinType === 'rapid' && inWindow(takenAt, 4)) rapid4 += med.units || 6;
    if (med && SULFONYLUREA.test(med.name) && inWindow(takenAt, 8)) sulf8 = 1;
  }
  const c = checkinAt(history, atISO);
  const m = microAt(history, atISO);
  const l = local(atISO, history.user.timezone);
  const hour = l.hour + l.minute / 60;
  const carbs = CARBS[m.after_meal_carbs] ?? CARBS[c.carbs_level] ?? 1;
  const skipped = m.skipped_meal === true || (typeof c.meals_count === 'number' && c.meals_count < 2) ? 1 : 0;
  const exercise = m.activity_now === 'active' ? 30 : typeof c.exercise_minutes === 'number' ? c.exercise_minutes : 0;
  const shaky = m.symptom_now === 'shaky' || c.shaky === true ? 1 : 0;
  const thirsty = m.symptom_now === 'thirsty' || c.thirst === true ? 1 : 0;
  const x = [
    last,
    last3.length ? last3.reduce((a, b) => a + b, 0) / last3.length : last,
    last - prev,
    n > 1 ? (ms(readings[n - 1].measuredAt) - ms(readings[n - 2].measuredAt)) / H : 0,
    Math.sin((2 * Math.PI * hour) / 24),
    Math.cos((2 * Math.PI * hour) / 24),
    missed6,
    taken6,
    rapid4,
    sulf8,
    carbs,
    skipped,
    exercise,
    shaky,
    c.dizzy === true ? 1 : 0,
    thirsty,
    c.frequent_urination === true ? 1 : 0,
    history.user.diabetesType === 'type1' ? 1 : 0,
  ];
  return { x, seq: sequence(readings, t) };
}

/**
 * Training rows: for each reading i (with ≥3 readings before it and ≤6 h after the previous one),
 * predict its class from what was known at the previous reading's time.
 */
export function glucoseRows(history) {
  const X = [];
  const seq = [];
  const y = [];
  const meta = [];
  const g = history.glucose;
  for (let i = 3; i < g.length; i++) {
    const tPrev = ms(g[i - 1].measuredAt);
    if (ms(g[i].measuredAt) - tPrev > HORIZON_H * H) continue;
    const f = glucoseFeatures(history, g[i - 1].measuredAt, g.slice(0, i));
    X.push(f.x);
    seq.push(f.seq);
    y.push(glucoseClass(g[i].mgDl));
    meta.push({ at: g[i - 1].measuredAt, target: g[i].measuredAt });
  }
  return { X, seq, y, meta };
}
