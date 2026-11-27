import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seed, DEMO_PASSWORD } from '../src/seed.js';

describe('seed', () => {
  const db = openDb(':memory:');
  const { users } = seed(db, { today: '2026-12-01', timezone: 'Asia/Kolkata' });
  const app = createApp({ db });

  it('creates two demo users who can log in', async () => {
    for (const email of ['riya@demo.app', 'arjun@demo.app']) {
      const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
      expect(res.status).toBe(200);
    }
    expect(users.riya.diabetesType).toBe('type2');
    expect(users.arjun.diabetesType).toBe('type1');
  });

  it('gives Riya 60 days of dose history with more Friday-evening misses', () => {
    const rows = db.prepare(
      `SELECT d.scheduled_at, d.status FROM doses d WHERE d.user_id = ? AND d.scheduled_at < ?`,
    ).all(users.riya.id, DateTime.fromISO('2026-12-01', { zone: 'Asia/Kolkata' }).toUTC().toISO());
    expect(rows.length).toBeGreaterThanOrEqual(100);
    const missed = (r) => r.status === 'skipped' || r.status === 'unconfirmed';
    const local = (r) => DateTime.fromISO(r.scheduled_at, { zone: 'utc' }).setZone('Asia/Kolkata');
    const friEve = rows.filter((r) => local(r).weekday === 5 && local(r).hour >= 18);
    const rate = (xs) => xs.filter(missed).length / xs.length;
    expect(rate(friEve)).toBeGreaterThan(rate(rows));
    expect(rows.every((r) => r.status !== 'pending')).toBe(true);
  });

  it("leaves today's doses pending", async () => {
    const [from, to] = [DateTime.fromISO('2026-12-01', { zone: 'Asia/Kolkata' }), DateTime.fromISO('2026-12-02', { zone: 'Asia/Kolkata' })];
    const today = db.prepare('SELECT status FROM doses WHERE user_id = ? AND scheduled_at >= ? AND scheduled_at < ?')
      .all(users.riya.id, from.toUTC().toISO(), to.toUTC().toISO());
    expect(today).toHaveLength(3);
    expect(today.every((d) => d.status === 'pending')).toBe(true);
  });

  it('adds glucose readings and check-ins', () => {
    expect(db.prepare('SELECT COUNT(*) AS n FROM glucose_readings WHERE user_id = ?').get(users.riya.id).n).toBe(240);
    expect(db.prepare('SELECT COUNT(*) AS n FROM checkins WHERE user_id = ?').get(users.arjun.id).n).toBeGreaterThan(40);
  });

  it('can be run twice without duplicating users', () => {
    seed(db, { today: '2026-12-01', timezone: 'Asia/Kolkata' });
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get().n).toBe(2);
  });

  it('gives each demo user a fresh reading so the glucose outlook shows on demo day', () => {
    const d = openDb(':memory:');
    const now = DateTime.fromISO('2026-12-01T10:00:00', { zone: 'Asia/Kolkata' });
    const { users: u } = seed(d, { today: '2026-12-01', timezone: 'Asia/Kolkata', now });
    for (const id of [u.riya.id, u.arjun.id]) {
      const last = d.prepare('SELECT measured_at FROM glucose_readings WHERE user_id = ? ORDER BY measured_at DESC LIMIT 1').get(id);
      const ageMin = now.diff(DateTime.fromISO(last.measured_at), 'minutes').minutes;
      expect(ageMin).toBeGreaterThanOrEqual(0);
      expect(ageMin).toBeLessThanOrEqual(60);
    }
  });
});
