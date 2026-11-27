import { DateTime } from 'luxon';
import { DOSE_SELECT, toDose } from '../doses/routes.js';
import { markUnconfirmed } from '../doses/respond.js';
import { materializeDoses } from '../schedule.js';
import { retrainUser } from '../ai/retrain.js';

export const FOLLOWUP_AFTER_MIN = 30;
export const SCHEDULE_AHEAD_DAYS = 14;

export const HIGH_RISK_LEAD_MIN = 15;

/** Minutes before the scheduled time to send the reminder: earlier when the AI predicts a likely miss. */
export function getLeadMinutes(dose) {
  return dose.riskLevel === 'high' ? HIGH_RISK_LEAD_MIN : 0;
}

const iso = (dt) => dt.toUTC().toISO();

/** Reminders that should go out at `now`. */
export function dueReminders(db, now = DateTime.utc()) {
  const out = [];
  // Look a bounded window ahead so a risk-based lead can bring reminders forward.
  const pending = db
    .prepare(`${DOSE_SELECT} WHERE d.status = 'pending' AND d.reminder_sent = 0 AND d.scheduled_at <= ?`)
    .all(iso(now.plus({ hours: 2 })));
  const risk = db.prepare("SELECT label FROM predictions WHERE kind = 'dose' AND dose_id = ? ORDER BY made_at DESC LIMIT 1");
  for (const row of pending) {
    const dose = { ...toDose(row), riskLevel: risk.get(row.id)?.label ?? null };
    const sendAt = DateTime.fromISO(row.scheduled_at, { zone: 'utc' }).minus({ minutes: getLeadMinutes(dose) });
    if (sendAt <= now) out.push({ dose, userId: row.user_id, kind: 'due' });
  }
  const snoozed = db
    .prepare(`${DOSE_SELECT} WHERE d.status = 'snoozed' AND d.reminder_sent = 0 AND d.snoozed_until <= ?`)
    .all(iso(now));
  for (const row of snoozed) out.push({ dose: toDose(row), userId: row.user_id, kind: 'due' });
  const followups = db
    .prepare(
      `${DOSE_SELECT} WHERE d.status = 'pending' AND d.reminder_sent = 1 AND d.followup_sent = 0 AND d.scheduled_at <= ?`,
    )
    .all(iso(now.minus({ minutes: FOLLOWUP_AFTER_MIN })));
  for (const row of followups) out.push({ dose: toDose(row), userId: row.user_id, kind: 'followup' });
  return out;
}

export function reminderPayload(dose, kind) {
  const m = dose.medicine;
  const amount = m.form === 'insulin' ? `${m.units} u` : m.doseText || m.strength || '';
  return {
    title: `${kind === 'followup' ? 'Reminder: ' : 'Time for '}${m.name}${amount ? ` ${amount}` : ''}`,
    body: 'Did you take it?',
    doseId: dose.id,
    kind,
    actions: ['taken', 'snooze', 'skipped'],
  };
}

/** One scheduler pass: send reminders, mark unanswered doses, top up the schedule after local midnight. */
export async function tick(db, sender, now = DateTime.utc(), { registry } = {}) {
  // First retire doses nobody answered, so a restart after downtime doesn't send a burst of stale reminders.
  markUnconfirmed(db, now);
  const subsFor = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?');
  const dropSub = db.prepare('DELETE FROM push_subscriptions WHERE id = ?');
  for (const r of dueReminders(db, now)) {
    const flag = r.kind === 'followup' ? 'followup_sent' : 'reminder_sent';
    db.prepare(`UPDATE doses SET ${flag} = 1 WHERE id = ?`).run(r.dose.id);
    const payload = reminderPayload(r.dose, r.kind);
    for (const sub of subsFor.all(r.userId)) {
      try {
        await sender.send({ endpoint: sub.endpoint, keys: JSON.parse(sub.keys_json) }, payload);
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) dropSub.run(sub.id);
        else console.warn('push failed', e.statusCode || e.message);
      }
    }
  }
  for (const u of db.prepare('SELECT id, timezone FROM users').all()) {
    const local = now.setZone(u.timezone);
    if (local.hour === 0 && local.minute === 5) topUpSchedule(db, u.id, now);
    if (registry && local.hour === 3 && local.minute === 0) await nightlyRetrain(db, registry, u.id);
  }
}

export function topUpSchedule(db, userId, now = DateTime.utc()) {
  return materializeDoses(db, userId, iso(now.minus({ days: 1 })), iso(now.plus({ days: SCHEDULE_AHEAD_DAYS })));
}

/** Retrain overnight only when there are new answered doses since the last run. */
async function nightlyRetrain(db, registry, userId) {
  const last = registry.userReport(userId)?.trainedAt || '0000';
  const fresh = db.prepare("SELECT 1 FROM doses WHERE user_id = ? AND responded_at > ? LIMIT 1").get(userId, last);
  if (!fresh) return;
  try {
    await retrainUser(db, registry, userId);
  } catch (e) {
    if (e.status !== 409) console.warn('nightly retrain failed', userId, e.message);
  }
}

export function startScheduler(db, sender, registry) {
  for (const u of db.prepare('SELECT id FROM users').all()) topUpSchedule(db, u.id);
  const run = () => tick(db, sender, DateTime.utc(), { registry }).catch((e) => console.error('scheduler', e));
  run();
  return setInterval(run, 60_000);
}
