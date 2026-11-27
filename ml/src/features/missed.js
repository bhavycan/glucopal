import { MISSED, LABELLED, ms, local, checkinAt, microAt } from '../history.js';

export const MISSED_FEATURES = [
  'hour_sin', 'hour_cos', 'is_evening', 'is_weekend', 'misses_3d', 'misses_7d', 'slot_miss_rate_14d',
  'late_rate_7d', 'prev_dose_missed', 'streak_taken', 'stress', 'sleep_hours', 'mood', 'busy_day', 'is_insulin',
];

const DAY = 24 * 3600 * 1000;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Feature vector for one dose, using only what was known before its scheduled time. */
export function missedDoseFeatures(history, dose, prior = null) {
  const tz = history.user.timezone;
  const t = ms(dose.scheduledAt);
  const l = local(dose.scheduledAt, tz);
  const hour = l.hour + l.minute / 60;
  const earlier = prior || history.doses.filter((d) => LABELLED.has(d.status) && ms(d.scheduledAt) < t);
  const within = (days) => earlier.filter((d) => ms(d.scheduledAt) >= t - days * DAY);
  const missedIn = (xs) => xs.filter((d) => MISSED.has(d.status)).length;

  const slot = l.toFormat('HH:mm');
  const sameSlot = within(14).filter((d) => d.medicineId === dose.medicineId && local(d.scheduledAt, tz).toFormat('HH:mm') === slot);
  const taken7 = within(7).filter((d) => d.status === 'taken' || d.status === 'taken_late');
  let streak = 0;
  for (let i = earlier.length - 1; i >= 0 && !MISSED.has(earlier[i].status) && streak < 20; i--) streak++;

  const c = checkinAt(history, dose.scheduledAt);
  const m = microAt(history, dose.scheduledAt);
  const med = history.medicines.find((x) => x.id === dose.medicineId);
  return [
    Math.sin((2 * Math.PI * hour) / 24),
    Math.cos((2 * Math.PI * hour) / 24),
    hour >= 18 ? 1 : 0,
    l.weekday === 5 || l.weekday === 6 ? 1 : 0,
    missedIn(within(3)),
    missedIn(within(7)),
    sameSlot.length ? missedIn(sameSlot) / sameSlot.length : 0,
    taken7.length ? taken7.filter((d) => d.status === 'taken_late').length / taken7.length : 0,
    earlier.length && MISSED.has(earlier[earlier.length - 1].status) ? 1 : 0,
    streak,
    num(m.current_stress, num(c.stress, 2.5)),
    num(c.sleep_hours, 7),
    num(c.mood, 3),
    m.busy_day === true ? 1 : 0,
    med?.form === 'insulin' ? 1 : 0,
  ];
}

/** Training rows: every answered dose (taken / late / skipped / unconfirmed), in time order. */
export function missedDoseRows(history) {
  const labelled = history.doses.filter((d) => LABELLED.has(d.status));
  const X = [];
  const y = [];
  const meta = [];
  labelled.forEach((dose, i) => {
    X.push(missedDoseFeatures(history, dose, labelled.slice(0, i).filter((d) => ms(d.scheduledAt) < ms(dose.scheduledAt))));
    y.push(MISSED.has(dose.status) ? 1 : 0);
    meta.push({ doseId: dose.id, scheduledAt: dose.scheduledAt });
  });
  return { X, y, meta };
}
