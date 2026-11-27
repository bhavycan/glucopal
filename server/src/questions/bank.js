import { DateTime } from 'luxon';

const scale = (id, text, low, high) => ({ id, text, kind: 'scale5', min: 1, max: 5, labels: [low, high] });
const yesno = (id, text) => ({ id, text, kind: 'yesno' });
const num = (id, text, min, max, unit) => ({ id, text, kind: 'number', min, max, unit });
const choice = (id, text, options) => ({ id, text, kind: 'choice', options: options.map(([value, label]) => ({ value, label })) });

const SHARED = [
  scale('mood', 'How are you feeling today?', 'Very low', 'Great'),
  scale('energy', 'How is your energy?', 'Exhausted', 'Full of energy'),
  scale('stress', 'How stressed are you?', 'Calm', 'Very stressed'),
  num('sleep_hours', 'How many hours did you sleep?', 0, 16, 'h'),
  scale('sleep_quality', 'How well did you sleep?', 'Badly', 'Very well'),
  yesno('thirst', 'Have you felt unusually thirsty?'),
  yesno('frequent_urination', 'Have you needed to urinate more than usual?'),
  yesno('shaky', 'Have you felt shaky or sweaty?'),
  yesno('dizzy', 'Have you felt dizzy or light-headed?'),
  yesno('blurred_vision', 'Has your vision been blurry?'),
  yesno('fatigue', 'Have you felt unusually tired?'),
  num('meals_count', 'How many meals did you eat?', 0, 8, 'meals'),
  choice('carbs_level', 'How carb-heavy was your food today?', [['low', 'Light'], ['medium', 'Normal'], ['high', 'Heavy']]),
  num('exercise_minutes', 'Minutes of exercise or walking?', 0, 600, 'min'),
];
const TYPE1 = [
  yesno('insulin_site_issue', 'Any pain, lumps or redness at injection sites?'),
  yesno('hypo_episode', 'Did you have a low (hypo) episode?'),
];
const TYPE2 = [
  choice('side_effects', 'Any side effects from your tablets?', [['none', 'None'], ['stomach', 'Stomach upset'], ['other', 'Something else']]),
];

export function dailyQuestions(diabetesType) {
  return [...SHARED, ...(diabetesType === 'type1' ? TYPE1 : TYPE2)];
}

const DOSE_INFORMED = new Set(['current_stress', 'busy_day', 'travel_today']);
const informs = (q) => ({ ...q, informs: DOSE_INFORMED.has(q.id) ? 'dose' : 'glucose' });

export const MICRO_POOL = [
  choice('after_meal_carbs', 'Your last meal was…', [['low', 'Light'], ['medium', 'Normal'], ['high', 'Heavy / sweet']]),
  scale('current_stress', 'How stressed do you feel right now?', 'Calm', 'Very stressed'),
  choice('activity_now', 'What have you been doing the last hour?', [['resting', 'Resting'], ['light', 'Light activity'], ['active', 'Exercise']]),
  choice('symptom_now', 'How do you feel right now?', [['fine', 'Fine'], ['shaky', 'Shaky / sweaty'], ['thirsty', 'Thirsty'], ['tired', 'Tired']]),
  yesno('ate_on_time', 'Did you eat your last meal at the usual time?'),
  yesno('skipped_meal', 'Did you skip a meal today?'),
  yesno('sugary_drink', 'Have you had a sugary drink today?'),
  scale('hunger_now', 'How hungry are you?', 'Not at all', 'Very'),
  yesno('busy_day', 'Is today busier than usual?'),
  yesno('travel_today', 'Are you travelling or away from home today?'),
  yesno('feeling_unwell', 'Do you feel ill (cold, fever, infection)?'),
  choice('next_meal_plan', 'Your next meal will be…', [['soon', 'Within an hour'], ['later', 'In a few hours'], ['unsure', 'Not sure']]),
].map(informs);

export const WHY = {
  dose: "Asked because GlucoPal isn't sure about your next dose",
  glucose: "Asked because GlucoPal isn't sure about your glucose later today",
};

/** 1 at p = 0.5, 0 at p = 0 or 1. */
export function doseUncertainty(p) {
  return 1 - 2 * Math.abs(p - 0.5);
}

/** Normalised entropy of the low/normal/high probabilities: 1 = uniform, 0 = certain. */
export function glucoseUncertainty(probs) {
  const ps = ['low', 'normal', 'high'].map((k) => Number(probs?.[k]) || 0);
  const h = ps.reduce((acc, p) => (p > 0 ? acc - p * Math.log(p) : acc), 0);
  return h / Math.log(3);
}

export const MICRO_PER_DAY = 3;

export function findQuestion(id, diabetesType) {
  return [...dailyQuestions(diabetesType), ...MICRO_POOL].find((q) => q.id === id) || null;
}

/** Returns an error message, or null when `value` is a valid answer to `q`. */
export function checkAnswer(q, value) {
  switch (q.kind) {
    case 'scale5':
      return Number.isInteger(value) && value >= 1 && value <= 5 ? null : 'Pick a value from 1 to 5';
    case 'yesno':
      return typeof value === 'boolean' ? null : 'Answer yes or no';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && value >= q.min && value <= q.max ? null : `Enter ${q.min}–${q.max}`;
    case 'choice':
      return q.options.some((o) => o.value === value) ? null : 'Pick one of the options';
    default:
      return 'Unknown question';
  }
}

/**
 * Next micro-question for the user, or null once MICRO_PER_DAY were asked today (user's local day).
 * Active learning (uncertainty sampling): with predictions, ask a question that informs whichever
 * model is least sure right now, and say why. Without predictions, pick at random.
 * predictions: { doses: [{ prob }], glucose: { probs: { low, normal, high } } | null }
 */
export function pickMicroQuestion(db, userId, now = DateTime.utc(), rng = Math.random, { predictions } = {}) {
  const user = db.prepare('SELECT timezone FROM users WHERE id = ?').get(userId);
  const day = now.setZone(user?.timezone || 'UTC').startOf('day');
  const asked = db
    .prepare('SELECT question_id FROM micro_answers WHERE user_id = ? AND asked_at >= ? AND asked_at < ?')
    .all(userId, day.toUTC().toISO(), day.plus({ days: 1 }).toUTC().toISO())
    .map((r) => r.question_id);
  if (asked.length >= MICRO_PER_DAY) return null;
  const open = MICRO_POOL.filter((q) => !asked.includes(q.id));
  const random = (list) => list[Math.floor(rng() * list.length)] || null;

  const doseU = Math.max(-1, ...(predictions?.doses || []).map((d) => doseUncertainty(d.prob)));
  const glucoseU = predictions?.glucose?.probs ? glucoseUncertainty(predictions.glucose.probs) : -1;
  if (doseU < 0 && glucoseU < 0) return random(open);

  const target = doseU >= glucoseU ? 'dose' : 'glucose';
  const preferred = open.filter((q) => q.informs === target);
  if (preferred.length) return { ...random(preferred), why: WHY[target] };
  return random(open);
}
