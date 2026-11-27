import { describe, it, expect } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import { makeApp, auth } from './helpers/app.js';
import { createUser } from '../src/auth/routes.js';
import { createPrescription } from '../src/prescriptions/routes.js';
import { materializeDoses } from '../src/schedule.js';
import { tick } from '../src/reminders/scheduler.js';
import { respondToDose } from '../src/doses/respond.js';
import { signToken, loadOrCreateSecret } from '../src/auth/middleware.js';

const newUser = (db, tz = 'Asia/Kolkata') =>
  createUser(db, { email: `r${Math.random()}@t.app`, password: 'password123', name: 'R', diabetesType: 'type2', timezone: tz });
const sender = () => { const sent = []; return { sent, send: async (s, p) => { sent.push(p); } }; };

describe('review fixes', () => {
  it('does not create doses from before the prescription was saved, nor push old ones', async () => {
    const { db } = makeApp();
    const u = newUser(db);
    db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, keys_json) VALUES (?, ?, ?)').run(u.id, 'https://p/1', '{}');
    const savedAt = DateTime.fromISO('2026-11-25T15:00', { zone: 'Asia/Kolkata' }).toUTC();
    createPrescription(db, u.id, { startDate: '2026-11-20', endDate: '2026-12-20', items: [{ name: 'Metformin', form: 'tablet', times: ['08:00', '21:00'] }] }, savedAt);
    const before = db.prepare('SELECT COUNT(*) AS n FROM doses WHERE scheduled_at < ?').get(savedAt.toISO()).n;
    expect(before).toBe(0);
    // a later top-up (e.g. server restart) must not backfill either
    materializeDoses(db, u.id, savedAt.minus({ days: 2 }).toISO(), savedAt.plus({ days: 3 }).toISO());
    expect(db.prepare('SELECT COUNT(*) AS n FROM doses WHERE scheduled_at < ?').get(savedAt.toISO()).n).toBe(0);
    const s = sender();
    await tick(db, s, savedAt.plus({ minutes: 1 }));
    expect(s.sent).toHaveLength(0);
  });

  it('marks long-overdue doses unconfirmed before sending, so downtime does not cause a burst', async () => {
    const { db } = makeApp();
    const u = newUser(db, 'UTC');
    db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, keys_json) VALUES (?, ?, ?)').run(u.id, 'https://p/2', '{}');
    createPrescription(db, u.id, { startDate: '2026-01-05', endDate: '2026-01-06', items: [{ name: 'Metformin', form: 'tablet', times: ['08:00'] }] },
      DateTime.fromISO('2026-01-05T00:00:00Z'));
    const s = sender();
    await tick(db, s, DateTime.fromISO('2026-01-05T11:00:00Z'));
    expect(s.sent).toHaveLength(0);
    expect(db.prepare("SELECT status FROM doses WHERE scheduled_at = '2026-01-05T08:00:00.000Z'").get().status).toBe('unconfirmed');
  });

  it('does not bring back doses of a stopped prescription', async () => {
    const { db, app } = makeApp();
    const u = newUser(db, 'UTC');
    const today = DateTime.utc().toISODate();
    const p = createPrescription(db, u.id, { startDate: today, endDate: DateTime.utc().plus({ days: 10 }).toISODate(), items: [{ name: 'M', form: 'tablet', times: ['00:00', '23:59'] }] },
      DateTime.utc().startOf('day'));
    const first = db.prepare('SELECT id, scheduled_at FROM doses ORDER BY scheduled_at').get();
    respondToDose(db, { doseId: first.id, userId: u.id, action: 'taken', now: DateTime.fromISO(first.scheduled_at) });
    expect((await request(app).delete(`/api/prescriptions/${p.prescription.id}`).set(auth(signToken(u.id)))).status).toBe(204);
    materializeDoses(db, u.id, DateTime.utc().minus({ days: 1 }).toISO(), DateTime.utc().plus({ days: 14 }).toISO());
    expect(db.prepare("SELECT COUNT(*) AS n FROM doses WHERE status = 'pending'").get().n).toBe(0);
    const list = await request(app).get('/api/prescriptions').set(auth(signToken(u.id)));
    expect(list.body[0].active).toBe(false);
  });

  it('removes a push subscription on logout', async () => {
    const { db, app } = makeApp();
    const u = newUser(db);
    db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, keys_json) VALUES (?, ?, ?)').run(u.id, 'https://p/3', '{}');
    const res = await request(app).delete('/api/push/subscribe').set(auth(signToken(u.id))).send({ endpoint: 'https://p/3' });
    expect(res.status).toBe(204);
    expect(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n).toBe(0);
  });

  it('never accepts tokens signed with the old default secret', async () => {
    const { db, app } = makeApp();
    const u = newUser(db);
    const forged = jwt.sign({ sub: u.id }, 'dev-secret');
    expect((await request(app).get('/api/me').set(auth(forged))).status).toBe(401);
  });

  it('creates a JWT secret file once and reuses it', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'jwt-')), 'jwt-secret');
    const a = loadOrCreateSecret(path);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(loadOrCreateSecret(path)).toBe(a);
  });
});
