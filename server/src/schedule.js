import { DateTime } from 'luxon';

/**
 * Every dose instant (UTC ISO) for local wall-clock `times` between startDate and endDate
 * (inclusive, in `timezone`), limited to [fromISO, toISO).
 */
export function buildSchedule({ times, startDate, endDate, timezone }, fromISO, toISO) {
  const from = DateTime.fromISO(fromISO, { zone: 'utc' });
  const to = DateTime.fromISO(toISO, { zone: 'utc' });
  const out = [];
  let day = DateTime.fromISO(startDate, { zone: timezone }).startOf('day');
  const last = DateTime.fromISO(endDate, { zone: timezone }).startOf('day');
  while (day <= last) {
    for (const t of times) {
      const at = DateTime.fromISO(`${day.toISODate()}T${t}`, { zone: timezone }).toUTC();
      if (at >= from && at < to) out.push(at.toISO());
    }
    day = day.plus({ days: 1 });
  }
  return out.sort();
}

const norm = (s) => DateTime.fromISO(s, { zone: 'utc' }).toUTC().toISO();
const maxISO = (a, b) => (norm(a) > norm(b) ? norm(a) : norm(b));
const minISO = (a, b) => (norm(a) < norm(b) ? norm(a) : norm(b));

/** Insert any missing dose rows for the user's medicines in [fromISO, toISO). Returns rows added. */
export function materializeDoses(db, userId, fromISO, toISO) {
  const user = db.prepare('SELECT timezone FROM users WHERE id = ?').get(userId);
  if (!user) return 0;
  const meds = db
    .prepare(
      `SELECT m.id, m.times_json, p.start_date, p.end_date, p.created_at, p.stopped_at FROM medicines m
       JOIN prescriptions p ON p.id = m.prescription_id WHERE m.user_id = ?`,
    )
    .all(userId);
  const insert = db.prepare('INSERT OR IGNORE INTO doses (medicine_id, user_id, scheduled_at) VALUES (?, ?, ?)');
  let added = 0;
  db.transaction(() => {
    for (const m of meds) {
      // Never schedule before the prescription was saved, nor after it was stopped.
      const from = maxISO(fromISO, m.created_at);
      const to = m.stopped_at ? minISO(toISO, m.stopped_at) : toISO;
      if (from >= to) continue;
      const instants = buildSchedule(
        { times: JSON.parse(m.times_json), startDate: m.start_date, endDate: m.end_date, timezone: user.timezone },
        from,
        to,
      );
      for (const at of instants) added += insert.run(m.id, userId, at).changes;
    }
  })();
  return added;
}

/** UTC ISO bounds of a local calendar day. */
export function localDayRange(date, timezone) {
  const start = DateTime.fromISO(date, { zone: timezone }).startOf('day');
  return [start.toUTC().toISO(), start.plus({ days: 1 }).toUTC().toISO()];
}
