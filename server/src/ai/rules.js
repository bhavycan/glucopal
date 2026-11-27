import { SULFONYLUREA } from '@glucopal/ml';

const H = 3600 * 1000;
const ms = (iso) => Date.parse(iso);
const MISSED = new Set(['skipped', 'unconfirmed']);

function todaysSignals(history, now) {
  const tz = history.user.timezone;
  const localDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz });
  const today = localDay(now);
  const checkin = history.checkins.find((c) => c.date === today)?.answers || {};
  const micro = {};
  for (const m of history.micro || []) if (ms(m.askedAt) <= ms(now) && localDay(m.askedAt) === today) micro[m.questionId] = m.answer;
  return { checkin, micro };
}

/**
 * Transparent safety rules that sit beside the models. They only warn; they never suggest treatment.
 * Returns [{ kind: 'glucose', label, reason, id }].
 */
export function applySafetyRules({ history, now }) {
  const t = ms(now);
  const out = [];
  const { checkin, micro } = todaysSignals(history, now);
  const meds = new Map(history.medicines.map((m) => [m.id, m]));

  const last = history.glucose.filter((g) => ms(g.measuredAt) <= t).at(-1);
  if (last && last.mgDl < 70 && t - ms(last.measuredAt) <= 6 * H) {
    out.push({ kind: 'glucose', label: 'low', id: 'recent_low', reason: 'Your last reading was low. Check your glucose again.' });
  }

  const shaky = checkin.shaky === true || micro.symptom_now === 'shaky';
  const skippedMeal = micro.skipped_meal === true || (typeof checkin.meals_count === 'number' && checkin.meals_count < 2);
  const loweringTaken = history.doses.some((d) => {
    const med = meds.get(d.medicineId);
    const at = d.respondedAt || d.scheduledAt;
    const lowering = med && (med.form === 'insulin' || SULFONYLUREA.test(med.name));
    return lowering && (d.status === 'taken' || d.status === 'taken_late') && ms(at) <= t && t - ms(at) <= 8 * H;
  });
  if (!out.length && shaky && skippedMeal && loweringTaken) {
    out.push({ kind: 'glucose', label: 'low', id: 'shaky_skipped_meal', reason: 'You feel shaky and skipped a meal after your medicine. Check your glucose.' });
  }

  const thirsty = checkin.thirst === true || micro.symptom_now === 'thirsty';
  const missedRecently = history.doses.some((d) => MISSED.has(d.status) && ms(d.scheduledAt) <= t && t - ms(d.scheduledAt) <= 12 * H);
  if (!out.length && thirsty && checkin.frequent_urination === true && missedRecently) {
    out.push({ kind: 'glucose', label: 'high', id: 'thirst_missed_dose', reason: 'Thirst and a missed dose often come before a high. Check your glucose.' });
  }
  return out;
}
