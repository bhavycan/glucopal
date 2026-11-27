import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { makeApp, registerUser, auth } from './helpers/app.js';
import { dailyQuestions, MICRO_POOL, pickMicroQuestion } from '../src/questions/bank.js';
import { createUser } from '../src/auth/routes.js';

describe('question bank', () => {
  it('tailors daily questions to diabetes type', () => {
    const t1 = dailyQuestions('type1').map((q) => q.id);
    const t2 = dailyQuestions('type2').map((q) => q.id);
    expect(t1).toContain('hypo_episode');
    expect(t1).toContain('insulin_site_issue');
    expect(t1).not.toContain('side_effects');
    expect(t2).toContain('side_effects');
    expect(t2).not.toContain('hypo_episode');
    for (const id of ['mood', 'energy', 'stress', 'sleep_hours', 'thirst', 'shaky', 'dizzy', 'carbs_level', 'exercise_minutes']) {
      expect(t2).toContain(id);
    }
  });

  it('has at least 10 micro-questions and stops after 3 a day', () => {
    expect(MICRO_POOL.length).toBeGreaterThanOrEqual(10);
    const { db } = makeApp();
    const u = createUser(db, { email: 'm@t.app', password: 'password123', name: 'M', diabetesType: 'type2', timezone: 'UTC' });
    const now = DateTime.fromISO('2026-01-05T10:00:00Z');
    const asked = new Set();
    for (let i = 0; i < 3; i++) {
      const q = pickMicroQuestion(db, u.id, now);
      expect(q).not.toBeNull();
      expect(asked.has(q.id)).toBe(false);
      asked.add(q.id);
      db.prepare('INSERT INTO micro_answers (user_id, question_id, answer_json, asked_at) VALUES (?, ?, ?, ?)')
        .run(u.id, q.id, '1', now.toISO());
    }
    expect(pickMicroQuestion(db, u.id, now)).toBeNull();
    expect(pickMicroQuestion(db, u.id, now.plus({ days: 1 }))).not.toBeNull();
  });
});

const sampleAnswer = (q) => (q.kind === 'choice' ? q.options[0].value : q.kind === 'yesno' ? true : q.min ?? 1);

describe('check-ins API', () => {
  it('upserts one check-in per date', async () => {
    const { app, db } = makeApp();
    const { token } = await registerUser(app);
    const a = await request(app).post('/api/checkins').set(auth(token)).send({ date: '2026-01-05', answers: { mood: 2, thirst: true } });
    expect(a.status).toBe(200);
    const b = await request(app).post('/api/checkins').set(auth(token)).send({ date: '2026-01-05', answers: { mood: 4 } });
    expect(b.status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) AS n FROM checkins').get().n).toBe(1);
    const list = await request(app).get('/api/checkins?from=2026-01-01&to=2026-01-31').set(auth(token));
    expect(list.body).toEqual([{ date: '2026-01-05', answers: { mood: 4 } }]);
  });

  it('rejects out-of-range and unknown answers', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app, { diabetesType: 'type2' });
    const bad = await request(app).post('/api/checkins').set(auth(token)).send({ date: '2026-01-05', answers: { mood: 9 } });
    expect(bad.status).toBe(400);
    expect(bad.body.fields['answers.mood']).toBeTruthy();
    const unknown = await request(app).post('/api/checkins').set(auth(token)).send({ date: '2026-01-05', answers: { hypo_episode: true } });
    expect(unknown.status).toBe(400);
  });

  it('serves daily questions for the user type and 204 when micro-questions run out', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app, { diabetesType: 'type1' });
    const daily = await request(app).get('/api/questions/daily').set(auth(token));
    expect(daily.body.map((q) => q.id)).toContain('hypo_episode');
    for (let i = 0; i < 3; i++) {
      const q = await request(app).get('/api/questions/micro').set(auth(token));
      expect(q.status).toBe(200);
      const ans = await request(app).post(`/api/questions/micro/${q.body.id}`).set(auth(token)).send({ answer: sampleAnswer(q.body) });
      expect(ans.status).toBe(201);
    }
    expect((await request(app).get('/api/questions/micro').set(auth(token))).status).toBe(204);
  });
});
