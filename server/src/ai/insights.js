import { DateTime } from 'luxon';
import { habitProfiles } from '@glucopal/ml';

const MISSED = new Set(['skipped', 'unconfirmed']);
const LABELLED = new Set(['taken', 'taken_late', 'skipped', 'unconfirmed']);
const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const REASONS = { forgot: 'Forgot', felt_fine: 'Felt fine', side_effects: 'Side effects', ran_out: 'Ran out', busy: 'Busy', other: 'Other' };
const slotName = (h) => (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');
const pct = (v) => Math.round(v * 100);

/** Up to 3 plain-language insights from the user's own history and today's predictions. */
export function buildInsights(history, prediction, nowISO = DateTime.utc().toISO()) {
  const tz = history.user.timezone;
  const now = DateTime.fromISO(nowISO, { zone: 'utc' }).setZone(tz);
  const loc = (iso) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz);
  const since = now.minus({ weeks: 8 });
  const recent = history.doses.filter((d) => LABELLED.has(d.status) && loc(d.scheduledAt) >= since && loc(d.scheduledAt) < now);
  const out = [];

  // 1. A dose today that the model thinks is easy to miss.
  const risky = (prediction?.doses || []).find((d) => d.level === 'high');
  if (risky) {
    const dose = history.doses.find((d) => d.id === risky.doseId);
    const med = history.medicines.find((m) => m.id === dose?.medicineId);
    if (dose && med) {
      const l = loc(dose.scheduledAt);
      const when = l.hour >= 17 ? "Tonight's" : `Today's ${l.toFormat('h:mm a')}`;
      out.push({ id: 'risky_dose', title: `${when} ${med.name} may be easy to miss`, body: risky.reasons?.[0] || 'Based on your recent routine', tone: 'warn' });
    }
  }

  // 2. A weekday + time-of-day pattern: rate ≥ 2× overall and at least 3 misses.
  if (recent.length >= 14) {
    const overall = recent.filter((d) => MISSED.has(d.status)).length / recent.length;
    const groups = new Map();
    for (const d of recent) {
      const l = loc(d.scheduledAt);
      const key = `${slotName(l.hour)}|${l.weekday}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    }
    let best = null;
    for (const [key, ds] of groups) {
      const misses = ds.filter((d) => MISSED.has(d.status)).length;
      const rate = misses / ds.length;
      if (misses >= 3 && rate >= 2 * overall && (!best || rate > best.rate)) best = { key, rate };
    }
    if (best) {
      const [slot, wd] = best.key.split('|');
      out.push({
        id: 'slot_pattern',
        title: `You miss your ${slot} dose more on ${WEEKDAYS[wd]}s`,
        body: `${pct(best.rate)}% missed on ${WEEKDAYS[wd]}s vs ${pct(overall)}% overall in the last 8 weeks.`,
        tone: 'warn',
      });
    }
  }

  // 3. Most common reason for skipping (at least 3 skips).
  const counts = {};
  for (const d of recent) if (d.status === 'skipped' && d.skipReason) counts[d.skipReason] = (counts[d.skipReason] || 0) + 1;
  const [topReason, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
  if (n >= 3) {
    out.push({ id: 'skip_reason', title: `'${REASONS[topReason] || topReason}' is your most common reason for skipping`, body: `${n} of your skipped doses in the last 8 weeks.`, tone: 'info' });
  }

  // 4. Streak of fully-taken days, counting back from yesterday.
  const byDay = new Map();
  for (const d of history.doses) {
    if (!LABELLED.has(d.status)) continue;
    const day = loc(d.scheduledAt).toISODate();
    byDay.set(day, (byDay.get(day) ?? true) && !MISSED.has(d.status));
  }
  let streak = 0;
  for (let day = now.minus({ days: 1 }); byDay.get(day.toISODate()) === true; day = day.minus({ days: 1 })) streak++;
  if (streak >= 3) out.push({ id: 'streak', title: `${streak} days in a row on track`, body: 'Every dose taken. Keep it going!', tone: 'good' });

  // 5. Which kind of day (k-means habit profile) goes with missed doses.
  const habits = habitProfiles(history);
  if (habits?.insight) out.push({ id: 'habit_profile', ...habits.insight, tone: 'info' });

  return out.slice(0, 3);
}
