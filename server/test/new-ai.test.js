import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { ModelRegistry } from '../src/ai/models.js';
import { signToken } from '../src/auth/middleware.js';
import { quickModels } from './helpers/models.js';
import { auth } from './helpers/app.js';

let modelsDir;
beforeAll(async () => { modelsDir = await quickModels(); }, 180_000);

function setup() {
  const db = openDb(':memory:');
  const { users } = seed(db, { today: DateTime.utc().toISODate(), timezone: 'UTC', retrain: false });
  const app = createApp({ db, registry: new ModelRegistry({ dir: modelsDir }) });
  // A fresh reading so the glucose model runs.
  db.prepare('INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, ?, ?)')
    .run(users.riya.id, DateTime.utc().minus({ minutes: 20 }).toISO(), 150, 'other');
  return { db, app, users, riya: auth(signToken(users.riya.id)), arjun: auth(signToken(users.arjun.id)) };
}

describe('digital twin API', () => {
  it('simulates a baseline and a scenario, with the model view and suggestions', async () => {
    const { app, riya } = setup();
    const base = await request(app).post('/api/ai/twin').set(riya).send({});
    expect(base.status).toBe(200);
    expect(base.body.baseline.points).toHaveLength(25);
    expect(base.body.context.startG).toBe(150);
    expect(base.body.model.baseline.normal).toBeGreaterThanOrEqual(0);
    const pizza = await request(app).post('/api/ai/twin').set(riya).send({ carbs: 120, mealInMin: 0, skipNextDose: true });
    expect(pizza.status).toBe(200);
    expect(pizza.body.projected.summary.peak).toBeGreaterThan(base.body.projected.summary.peak);
    expect(pizza.body.problem).toBe('high');
    expect(pizza.body.suggestions.length).toBeGreaterThan(0);
    expect(pizza.body.suggestions[0].tirAfter).toBeGreaterThanOrEqual(pizza.body.suggestions[0].tirBefore);
  }, 60_000);

  it('rejects silly numbers', async () => {
    const { app, riya } = setup();
    const res = await request(app).post('/api/ai/twin').set(riya).send({ carbs: 9999 });
    expect(res.status).toBe(400);
  });
});

describe('explainable AI API', () => {
  it('explains the glucose outlook and each pending dose', async () => {
    const { app, riya } = setup();
    const res = await request(app).get('/api/ai/explain').set(riya);
    expect(res.status).toBe(200);
    expect(res.body.glucose.contributions.length).toBeGreaterThan(5);
    expect(['low', 'normal', 'high']).toContain(res.body.glucose.label);
    for (const d of res.body.doses) expect(d.contributions.length).toBeGreaterThan(5);
  }, 60_000);
});

describe('doctor report API', () => {
  it('returns consensus metrics, AGP, adherence and a summary', async () => {
    const { app, riya } = setup();
    const res = await request(app).get('/api/ai/report?days=30').set(riya);
    expect(res.status).toBe(200);
    expect(res.body.metrics.tir).toBeGreaterThan(0);
    expect(res.body.metrics.gmi).toBeGreaterThan(4);
    expect(res.body.agp).toHaveLength(24);
    expect(res.body.adherence.medicines.map((m) => m.name)).toContain('Metformin');
    expect(res.body.summary.length).toBeGreaterThan(1);
    expect(res.body.daily.length).toBeGreaterThan(20);
    expect((await request(app).get('/api/ai/report?days=5').set(riya)).status).toBe(400);
  });

  it('lists the NLP model in the AI Lab', async () => {
    const { app, riya } = setup();
    const res = await request(app).get('/api/ai/lab').set(riya);
    expect(res.body.nlp.accuracy).toBeGreaterThan(0.85);
  });
});

describe('Ask GlucoPal API', () => {
  const ask = (app, who, text) => request(app).post('/api/assistant').set(who).send({ text });

  it('logs a glucose reading from a sentence', async () => {
    const { db, app, users, riya } = setup();
    const res = await ask(app, riya, 'my sugar is 132 after lunch');
    expect(res.body.intent).toBe('log_glucose');
    expect(res.body.done).toBe(true);
    const last = db.prepare('SELECT mg_dl, context FROM glucose_readings WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(users.riya.id);
    expect(last).toEqual({ mg_dl: 132, context: 'after_meal' });
  });

  it('marks the nearest open dose of the named medicine', async () => {
    const { db, app, users, riya } = setup();
    const res = await ask(app, riya, 'I took my metformn');
    expect(res.body.intent).toBe('took_dose');
    if (res.body.done) {
      const d = db.prepare('SELECT status FROM doses WHERE id = ?').get(res.body.dose.id);
      expect(['taken', 'taken_late']).toContain(d.status);
      expect(res.body.dose.medicine.name).toBe('Metformin');
    } else {
      expect(res.body.reply).toMatch(/couldn't find|no open dose/i);
    }
    expect(users.riya.id).toBeTruthy();
  });

  it('routes what-if and report questions to the right screens', async () => {
    const { app, riya } = setup();
    expect((await ask(app, riya, 'what if I eat pizza')).body.action.to).toBe('/twin?carbs=70');
    expect((await ask(app, riya, 'show my doctor report')).body.action.to).toBe('/report');
    const outlook = await ask(app, riya, 'will I go low today?');
    expect(outlook.body.intent).toBe('outlook');
    expect(outlook.body.reply).toMatch(/next 6 hours/);
    const why = await ask(app, riya, 'why?');
    expect(why.body.intent).toBe('explain');
  }, 60_000);

  it('gives safety advice for low symptoms and needs a login', async () => {
    const { app, riya } = setup();
    const res = await ask(app, riya, 'I feel shaky');
    expect(res.body.urgent).toBe(true);
    expect(res.body.reply).toMatch(/15 g/);
    expect((await request(app).post('/api/assistant').send({ text: 'hi' })).status).toBe(401);
    expect((await ask(app, riya, '')).status).toBe(400);
  });
});
