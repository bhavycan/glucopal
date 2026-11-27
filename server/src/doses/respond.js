import { DateTime } from 'luxon';
import { HttpError } from '../errors.js';
import { getDose } from './routes.js';

export const SKIP_REASONS = ['forgot', 'felt_fine', 'side_effects', 'ran_out', 'busy', 'other'];
export const LATE_AFTER_MIN = 60;
export const SNOOZE_MIN = 15;
export const UNCONFIRMED_AFTER_MIN = 60;

const OPEN = ['pending', 'snoozed', 'unconfirmed'];
const TAKEN = ['taken', 'taken_late'];

/** Apply a "Did you take it?" answer. action: 'taken' | 'skipped' | 'snooze'. */
export function respondToDose(db, { doseId, userId, action, reason, confirmedByScan = false, now = DateTime.utc() }) {
  const row = db.prepare('SELECT * FROM doses WHERE id = ? AND user_id = ?').get(doseId, userId);
  if (!row) throw new HttpError(404, 'Dose not found');
  const nowISO = now.toUTC().toISO();
  const scheduled = DateTime.fromISO(row.scheduled_at, { zone: 'utc' });

  if (action === 'taken') {
    if (TAKEN.includes(row.status)) {
      // Repeat tap: keep the first answer, only add a scan confirmation.
      if (confirmedByScan) db.prepare('UPDATE doses SET confirmed_by_scan = 1 WHERE id = ?').run(doseId);
    } else {
      const late = now.diff(scheduled, 'minutes').minutes > LATE_AFTER_MIN;
      db.prepare(
        `UPDATE doses SET status = ?, responded_at = ?, skip_reason = NULL, snoozed_until = NULL,
         confirmed_by_scan = ? WHERE id = ?`,
      ).run(late ? 'taken_late' : 'taken', nowISO, confirmedByScan ? 1 : 0, doseId);
    }
  } else if (action === 'skipped') {
    const r = reason ?? 'other';
    if (!SKIP_REASONS.includes(r)) throw new HttpError(400, 'Unknown reason', { reason: 'Choose one of the listed reasons' });
    db.prepare(
      `UPDATE doses SET status = 'skipped', responded_at = ?, skip_reason = ?, snoozed_until = NULL,
       confirmed_by_scan = 0 WHERE id = ?`,
    ).run(nowISO, r, doseId);
  } else if (action === 'snooze') {
    if (!OPEN.includes(row.status)) throw new HttpError(409, 'This dose is already answered');
    db.prepare(`UPDATE doses SET status = 'snoozed', snoozed_until = ?, reminder_sent = 0 WHERE id = ?`)
      .run(now.plus({ minutes: SNOOZE_MIN }).toUTC().toISO(), doseId);
  } else {
    throw new HttpError(400, 'Unknown action', { action: 'Use taken, skipped or snooze' });
  }
  return getDose(db, userId, doseId);
}

/** Pending doses 60+ min past schedule (or past snooze end) become 'unconfirmed'. Returns count. */
export function markUnconfirmed(db, now = DateTime.utc()) {
  const cutoff = now.minus({ minutes: UNCONFIRMED_AFTER_MIN }).toUTC().toISO();
  return db
    .prepare(
      `UPDATE doses SET status = 'unconfirmed'
       WHERE (status = 'pending' AND scheduled_at <= ?)
          OR (status = 'snoozed' AND snoozed_until <= ?)`,
    )
    .run(cutoff, cutoff).changes;
}
