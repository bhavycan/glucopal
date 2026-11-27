import { DateTime } from 'luxon';
import { glucoseClass, CLASSES } from '@glucopal/ml';

/** Fill in what actually happened for predictions that can now be checked. */
export function resolveOutcomes(db, now = DateTime.utc()) {
  const nowISO = now.toUTC().toISO();
  db.prepare(
    `UPDATE predictions SET outcome = CASE
       (SELECT status FROM doses WHERE doses.id = predictions.dose_id)
       WHEN 'skipped' THEN 'missed' WHEN 'unconfirmed' THEN 'missed'
       WHEN 'taken' THEN 'taken' WHEN 'taken_late' THEN 'taken' END
     WHERE kind = 'dose' AND outcome IS NULL
       AND (SELECT status FROM doses WHERE doses.id = predictions.dose_id) IN ('skipped','unconfirmed','taken','taken_late')`,
  ).run();
  const open = db.prepare("SELECT id, user_id, made_at, horizon_end FROM predictions WHERE kind = 'glucose' AND outcome IS NULL AND made_at <= ?").all(nowISO);
  const firstReading = db.prepare('SELECT mg_dl FROM glucose_readings WHERE user_id = ? AND measured_at > ? AND measured_at <= ? ORDER BY measured_at LIMIT 1');
  const set = db.prepare('UPDATE predictions SET outcome = ? WHERE id = ?');
  for (const p of open) {
    const r = firstReading.get(p.user_id, p.made_at, p.horizon_end < nowISO ? p.horizon_end : nowISO);
    if (r) set.run(CLASSES[glucoseClass(r.mg_dl)], p.id);
  }
}
