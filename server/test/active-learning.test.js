import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { pickMicroQuestion, MICRO_POOL } from '../src/questions/bank.js';
import { createUser } from '../src/auth/routes.js';
import { makeApp, auth } from './helpers/app.js';
import { signToken } from '../src/auth/middleware.js';

const NOW = DateTime.fromISO('2026-01-05T10:00:00Z');
const user = (db) => createUser(db, { email: `a${Math.random()}@t.app`, password: 'password123', name: 'A', diabetesType: 'type2', timezone: 'UTC' });
const answer = (db, u, id) => db.prepare('INSERT INTO micro_answers (user_id, question_id, answer_json, asked_at) VALUES (?, ?, ?, ?)').run(u.id, id, 'true', NOW.toISO());

describe('active-learning question picker', () => {
  it('every micro question says which model it helps', () => {
    for (const q of MICRO_POOL) expect(['dose', 'glucose']).toContain(q.informs);
  });

  it('asks about the next dose when the dose model is unsure', () => {
    const { db } = makeApp();
    const u = user(db);
    const q = pickMicroQuestion(db, u.id, NOW, Math.random, { predictions: { doses: [{ prob: 0.5 }], glucose: { probs: { low: 0.02, normal: 0.96, high: 0.02 } } } });
    expect(q.informs).toBe('dose');
    expect(q.why).toBe("Asked because GlucoPal isn't sure about your next dose");
  });

  it('asks about glucose when the glucose model is unsure', () => {
    const { db } = makeApp();
    const u = user(db);
    const q = pickMicroQuestion(db, u.id, NOW, Math.random, { predictions: { doses: [{ prob: 0.05 }], glucose: { probs: { low: 0.33, normal: 0.34, high: 0.33 } } } });
    expect(q.informs).toBe('glucose');
    expect(q.why).toBe("Asked because GlucoPal isn't sure about your glucose later today");
  });

  it('still stops after 3 questions a day', () => {
    const { db } = makeApp();
    const u = user(db);
    ['busy_day', 'current_stress', 'travel_today'].forEach((id) => answer(db, u, id));
    expect(pickMicroQuestion(db, u.id, NOW, Math.random, { predictions: { doses: [{ prob: 0.5 }] } })).toBeNull();
  });

  it('the API uses stored predictions', async () => {
    const { db, app } = makeApp();
    const u = user(db);
    db.prepare("INSERT INTO predictions (user_id, kind, made_at, horizon_end, prob_json, label, source) VALUES (?, 'glucose', ?, ?, ?, 'normal', 'model')")
      .run(u.id, DateTime.utc().toISO(), DateTime.utc().plus({ hours: 6 }).toISO(), JSON.stringify({ low: 0.33, normal: 0.34, high: 0.33 }));
    const res = await request(app).get('/api/questions/micro').set(auth(signToken(u.id)));
    expect(res.body.informs).toBe('glucose');
    expect(res.body.why).toMatch(/glucose/);
  });
});
