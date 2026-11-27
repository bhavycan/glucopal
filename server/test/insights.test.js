import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { buildInsights } from '../src/ai/insights.js';
import { resolveOutcomes } from '../src/ai/outcomes.js';
import { makeApp, userWithDose, auth } from './helpers/app.js';
import { signToken } from '../src/auth/middleware.js';

// 8 weeks ending Thu 2026-02-26: Metformin 08:00 and 21:00; Friday evenings mostly missed.
function riyaLike({ fridayMiss = true } = {}) {
  const doses = [];
  let id = 0;
  for (let d = DateTime.fromISO('2026-01-02', { zone: 'utc' }); d <= DateTime.fromISO('2026-02-26', { zone: 'utc' }); d = d.plus({ days: 1 })) {
    for (const hhmm of ['08:00', '21:00']) {
      const at = DateTime.fromISO(`${d.toISODate()}T${hhmm}`, { zone: 'utc' });
      const missed = (fridayMiss && d.weekday === 5 && hhmm === '21:00' && d.day % 7 !== 6) || (d.day === 11 && hhmm === '08:00');
      doses.push({ id: ++id, medicineId: 1, scheduledAt: at.toISO(), status: missed ? 'skipped' : 'taken', respondedAt: at.toISO(), skipReason: missed ? 'busy' : null });
    }
  }
  return {
    user: { diabetesType: 'type2', timezone: 'UTC' },
    medicines: [{ id: 1, name: 'Metformin', form: 'tablet', times: ['08:00', '21:00'] }],
    doses, checkins: [], glucose: [], micro: [],
  };
}

describe('buildInsights', () => {
  it('spots the Friday-evening pattern', () => {
    const out = buildInsights(riyaLike(), { doses: [] }, '2026-02-27T06:00:00.000Z');
    const slot = out.find((i) => i.id === 'slot_pattern');
    expect(slot.title).toBe('You miss your evening dose more on Fridays');
    expect(slot.body).toMatch(/^\d+% missed on Fridays vs \d+% overall in the last 8 weeks\.$/);
    expect(slot.tone).toBe('warn');
  });

  it('celebrates a streak and names the common skip reason', () => {
    const out = buildInsights(riyaLike(), { doses: [] }, '2026-02-27T06:00:00.000Z');
    expect(out.find((i) => i.id === 'streak')).toMatchObject({ title: '15 days in a row on track', tone: 'good' });
    expect(out.find((i) => i.id === 'skip_reason').title).toBe("'Busy' is your most common reason for skipping");
    expect(out.length).toBeLessThanOrEqual(3);
  });

  it('warns about a high-risk dose today', () => {
    const h = riyaLike({ fridayMiss: false });
    const pred = { doses: [{ doseId: h.doses.at(-1).id, level: 'high', reasons: ['You missed your last dose'] }] };
    const out = buildInsights(h, pred, '2026-02-26T12:00:00.000Z');
    expect(out[0]).toMatchObject({ id: 'risky_dose', title: "Tonight's Metformin may be easy to miss", body: 'You missed your last dose' });
  });
});

describe('outcomes and feedback', () => {
  it('resolves a glucose prediction from the first reading inside its horizon', () => {
    const { db } = makeApp();
    const { user } = userWithDose(db);
    const ins = db.prepare("INSERT INTO predictions (user_id, kind, made_at, horizon_end, label, source) VALUES (?, 'glucose', ?, ?, 'low', 'model')");
    const a = ins.run(user.id, '2026-01-05T10:00:00.000Z', '2026-01-05T16:00:00.000Z').lastInsertRowid;
    const b = ins.run(user.id, '2026-01-05T18:00:00.000Z', '2026-01-06T00:00:00.000Z').lastInsertRowid;
    db.prepare("INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, '2026-01-05T12:00:00.000Z', 62, 'other')").run(user.id);
    db.prepare("INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, '2026-01-06T07:00:00.000Z', 200, 'fasting')").run(user.id);
    resolveOutcomes(db, DateTime.fromISO('2026-01-06T08:00:00Z'));
    expect(db.prepare('SELECT outcome FROM predictions WHERE id = ?').get(a).outcome).toBe('low');
    expect(db.prepare('SELECT outcome FROM predictions WHERE id = ?').get(b).outcome).toBeNull();
  });

  it('resolves a dose prediction once the dose is answered', () => {
    const { db } = makeApp();
    const { user, doseId } = userWithDose(db);
    const id = db.prepare("INSERT INTO predictions (user_id, kind, dose_id, made_at, horizon_end, label, source) VALUES (?, 'dose', ?, '2026-01-05T07:00:00.000Z', '2026-01-05T09:00:00.000Z', 'high', 'model')").run(user.id, doseId).lastInsertRowid;
    db.prepare("UPDATE doses SET status = 'skipped' WHERE id = ?").run(doseId);
    resolveOutcomes(db, DateTime.fromISO('2026-01-05T10:00:00Z'));
    expect(db.prepare('SELECT outcome FROM predictions WHERE id = ?').get(id).outcome).toBe('missed');
  });

  it('stores feedback, but not on another user’s prediction', async () => {
    const { db, app } = makeApp();
    const a = userWithDose(db);
    const b = userWithDose(db);
    const id = db.prepare("INSERT INTO predictions (user_id, kind, made_at, horizon_end, label, source) VALUES (?, 'glucose', '2026-01-05T10:00:00.000Z', '2026-01-05T16:00:00.000Z', 'low', 'model')").run(a.user.id).lastInsertRowid;
    expect((await request(app).post(`/api/predictions/${id}/feedback`).set(auth(signToken(b.user.id))).send({ happened: true })).status).toBe(404);
    const ok = await request(app).post(`/api/predictions/${id}/feedback`).set(auth(signToken(a.user.id))).send({ happened: false });
    expect(ok.status).toBe(200);
    expect(db.prepare('SELECT feedback FROM predictions WHERE id = ?').get(id).feedback).toBe('did_not_happen');
    expect((await request(app).post(`/api/predictions/${id}/feedback`).set(auth(signToken(a.user.id))).send({ happened: 'yes' })).status).toBe(400);
  });
});

describe('habit profile insight (k-means)', () => {
  // 16 days ending Wed 2026-03-18: even days busy (stress 5, 5 h sleep, evening dose missed).
  function habitLike() {
    const doses = [];
    const checkins = [];
    let id = 0;
    for (let d = 0; d < 16; d++) {
      const date = DateTime.fromISO('2026-03-03', { zone: 'utc' }).plus({ days: d }).toISODate();
      const busy = d % 2 === 0;
      doses.push({ id: ++id, medicineId: 1, scheduledAt: `${date}T08:00:00.000Z`, status: 'taken', respondedAt: `${date}T08:05:00.000Z` });
      doses.push({ id: ++id, medicineId: 1, scheduledAt: `${date}T21:00:00.000Z`, status: busy ? 'skipped' : 'taken', respondedAt: `${date}T21:05:00.000Z` });
      checkins.push({ date, answers: { stress: busy ? 5 : 1, sleep_hours: busy ? 5 : 8, exercise_minutes: 0 } });
    }
    return { user: { diabetesType: 'type2', timezone: 'UTC' }, medicines: [{ id: 1, name: 'Metformin', form: 'tablet', times: ['08:00', '21:00'] }], doses, checkins, glucose: [], micro: [] };
  }

  it('says which kind of day goes with missed doses', () => {
    const out = buildInsights(habitLike(), { doses: [] }, '2026-03-19T10:00:00.000Z');
    const habit = out.find((i) => i.id === 'habit_profile');
    expect(habit).toMatchObject({ tone: 'info', title: 'On your "Busy, short-sleep days" you miss more doses' });
  });
});
