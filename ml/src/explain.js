/*
 * Explainable AI for single predictions.
 *
 * Occlusion attribution (a simple, model-agnostic cousin of SHAP): for one group of inputs at a time,
 * replace the user's value with the training average (the normaliser mean) and re-run the model.
 * contribution = P(class | real inputs) − P(class | that group set to average).
 * Positive → that input pushes the prediction towards the class; negative → away from it.
 *
 * What-if: edit the glucose features the way a scenario would (eat, walk, take insulin, skip a tablet)
 * and re-run the real model. Counterfactuals: try a list of small, realistic actions and report the
 * ones that lower the risk the most.
 */
import { GLUCOSE_FEATURES, CLASSES, SEQ_LEN } from './features/glucose.js';
import { MISSED_FEATURES } from './features/missed.js';
import { predictGlucose } from './models/glucose.js';
import { predictProba } from './models/missed.js';

export const GLUCOSE_GROUPS = [
  { id: 'last_reading', label: 'Your latest readings', features: ['last_mgdl', 'mean_last3'] },
  { id: 'trend', label: 'Rising or falling trend', features: ['delta_last', 'hours_between_last2'] },
  { id: 'time_of_day', label: 'Time of day', features: ['hour_sin', 'hour_cos'] },
  { id: 'missed_dose', label: 'A missed dose (last 6 h)', features: ['missed_dose_6h'] },
  { id: 'doses_taken', label: 'Doses taken (last 6 h)', features: ['doses_taken_6h'] },
  { id: 'rapid_insulin', label: 'Mealtime insulin on board', features: ['rapid_units_4h'] },
  { id: 'sulfonylurea', label: 'Glucose-lowering tablet', features: ['sulfonylurea_8h'] },
  { id: 'carbs', label: 'Carbs eaten today', features: ['carbs_level'] },
  { id: 'skipped_meal', label: 'Skipped meal', features: ['skipped_meal'] },
  { id: 'exercise', label: 'Exercise', features: ['exercise_minutes'] },
  { id: 'symptoms', label: 'Symptoms you reported', features: ['shaky', 'dizzy', 'thirst', 'frequent_urination'] },
  { id: 'diabetes_type', label: 'Diabetes type', features: ['is_type1'] },
];

export const MISSED_GROUPS = [
  { id: 'time_of_day', label: 'Time of day', features: ['hour_sin', 'hour_cos', 'is_evening'] },
  { id: 'weekend', label: 'Weekend', features: ['is_weekend'] },
  { id: 'recent_misses', label: 'Recent missed doses', features: ['misses_3d', 'misses_7d', 'prev_dose_missed'] },
  { id: 'slot_history', label: 'Your record at this dose time', features: ['slot_miss_rate_14d'] },
  { id: 'lateness', label: 'Taking doses late lately', features: ['late_rate_7d'] },
  { id: 'streak', label: 'Your current streak', features: ['streak_taken'] },
  { id: 'stress', label: 'Stress today', features: ['stress'] },
  { id: 'sleep', label: 'Last night\'s sleep', features: ['sleep_hours'] },
  { id: 'mood', label: 'Mood today', features: ['mood'] },
  { id: 'busy', label: 'Busy day', features: ['busy_day'] },
  { id: 'insulin', label: 'Insulin vs tablet', features: ['is_insulin'] },
];

const idx = (names, f) => {
  const i = names.indexOf(f);
  if (i === -1) throw new Error(`Unknown feature ${f}`);
  return i;
};
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const emptySeq = () => Array.from({ length: SEQ_LEN }, () => Array(7).fill(0));

function occlude(x, groups, names, mean) {
  return groups.map((g) => {
    const copy = x.slice();
    for (const f of g.features) copy[idx(names, f)] = mean[idx(names, f)];
    return copy;
  });
}

/**
 * Local explanation of one glucose prediction. `model` is { model, norm, kind }.
 * Returns { label, probs, contributions: [{ id, label, value }] } sorted by |value|.
 */
export function explainGlucose(tf, model, { x, seq }, label = null) {
  const [probs] = predictGlucose(tf, model.model, model.norm, model.kind, { X: [x], seq: [seq] });
  const cls = label || CLASSES.reduce((a, c) => (probs[c] > probs[a] ? c : a), 'normal');
  const occluded = occlude(x, GLUCOSE_GROUPS, GLUCOSE_FEATURES, model.norm.mean);
  const X = [...occluded];
  const S = occluded.map(() => seq);
  const withSeq = model.kind === 'lstm';
  if (withSeq) { X.push(x); S.push(emptySeq()); }
  const out = predictGlucose(tf, model.model, model.norm, model.kind, { X, seq: S });
  const contributions = GLUCOSE_GROUPS.map((g, i) => ({ id: g.id, label: g.label, value: round(probs[cls] - out[i][cls]) }));
  if (withSeq) contributions.push({ id: 'sequence', label: 'Shape of your last 6 readings (LSTM)', value: round(probs[cls] - out.at(-1)[cls]) });
  contributions.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return { label: cls, probs, contributions, method: 'occlusion' };
}

/** Local explanation of one missed-dose prediction. `model` is { model, norm }. */
export function explainMissed(tf, model, x) {
  const [p] = predictProba(tf, model.model, model.norm, [x]);
  const occluded = occlude(x, MISSED_GROUPS, MISSED_FEATURES, model.norm.mean);
  const ps = predictProba(tf, model.model, model.norm, occluded);
  const contributions = MISSED_GROUPS.map((g, i) => ({ id: g.id, label: g.label, value: round(p - ps[i]) }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return { prob: p, contributions, method: 'occlusion' };
}

const CARB_LEVEL = (g) => (g <= 0 ? 0 : g < 45 ? 0 : g < 90 ? 1 : 2);

/** Glucose features after a what-if scenario (see simulateTwin for the scenario shape). */
export function applyScenario(x, scenario = {}) {
  const out = x.slice();
  const set = (f, v) => { out[idx(GLUCOSE_FEATURES, f)] = v; };
  const get = (f) => out[idx(GLUCOSE_FEATURES, f)];
  if (scenario.meal) {
    const carbs = scenario.meal.carbs ?? 0;
    set('carbs_level', Math.max(get('carbs_level'), CARB_LEVEL(carbs)));
    if (carbs === 0) set('skipped_meal', 1);
    else set('skipped_meal', 0);
  }
  if (scenario.exercise?.minutes) set('exercise_minutes', get('exercise_minutes') + scenario.exercise.minutes);
  if (scenario.rapid?.units) set('rapid_units_4h', get('rapid_units_4h') + scenario.rapid.units);
  if (scenario.basal) {
    set('missed_dose_6h', 0);
    set('doses_taken_6h', get('doses_taken_6h') + 1);
  }
  if (scenario.skipBasal) set('missed_dose_6h', 1);
  if (scenario.sulfonylurea) set('sulfonylurea_8h', 1);
  return out;
}

/** The real model's class probabilities for several scenarios at once. */
export function whatIfModel(tf, model, { x, seq }, scenarios) {
  const X = scenarios.map((s) => applyScenario(x, s));
  return predictGlucose(tf, model.model, model.norm, model.kind, { X, seq: X.map(() => seq) });
}

/** Candidate actions the counterfactual search may suggest. */
export function candidateActions({ hasRapid = false, rapidUnits = 6, hasBasal = true, lastG = 130 } = {}) {
  const acts = [
    { id: 'walk20', text: 'Take a 20-minute walk', scenario: { exercise: { atMin: 0, minutes: 20 } } },
    { id: 'walk40', text: 'Take a 40-minute walk', scenario: { exercise: { atMin: 0, minutes: 40 } } },
    { id: 'lowcarb', text: 'Choose a low-carb meal (~30 g)', scenario: { meal: { atMin: 30, carbs: 30 } } },
    { id: 'snack', text: 'Have a small snack (~20 g carbs)', scenario: { meal: { atMin: 0, carbs: 20 } } },
  ];
  if (hasBasal) acts.push({ id: 'take_dose', text: 'Take your next dose on time', scenario: { basal: { atMin: 0 } } });
  if (hasRapid && lastG > 150) acts.push({ id: 'correction', text: `Check with your plan about a correction dose (${Math.max(1, Math.round(rapidUnits / 3))} units)`, scenario: { rapid: { atMin: 0, units: Math.max(1, Math.round(rapidUnits / 3)) } } });
  return acts;
}
