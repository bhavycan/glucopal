import request from 'supertest';
import { createApp } from '../../src/app.js';
import { openDb } from '../../src/db.js';

export function makeApp() {
  const db = openDb(':memory:');
  return { db, app: createApp({ db }) };
}

let n = 0;
export async function registerUser(app, overrides = {}) {
  n += 1;
  const body = {
    email: `user${n}@test.app`,
    password: 'password123',
    name: `User ${n}`,
    diabetesType: 'type2',
    timezone: 'Asia/Kolkata',
    ...overrides,
  };
  const res = await request(app).post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, password: body.password };
}

export const auth = (token) => ({ Authorization: `Bearer ${token}` });

import { DateTime } from 'luxon';
import { createUser } from '../../src/auth/routes.js';
import { createPrescription } from '../../src/prescriptions/routes.js';

/** A user (UTC) with one tablet at 08:00 on 2026-01-05; returns { user, doseId, at }. */
export function userWithDose(db, { email = `d${Math.random()}@t.app`, times = ['08:00'] } = {}) {
  const user = createUser(db, { email, password: 'password123', name: 'D', diabetesType: 'type2', timezone: 'UTC' });
  createPrescription(db, user.id, {
    startDate: '2026-01-05', endDate: '2026-01-05',
    items: [{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times }],
  }, DateTime.fromISO('2026-01-05T00:00:00Z'));
  const dose = db.prepare('SELECT id, scheduled_at FROM doses WHERE user_id = ? ORDER BY scheduled_at').get(user.id);
  return { user, doseId: dose.id, at: DateTime.fromISO(dose.scheduled_at, { zone: 'utc' }) };
}
