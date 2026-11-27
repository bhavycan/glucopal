import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { ModelRegistry } from '../src/ai/models.js';
import { signToken } from '../src/auth/middleware.js';
import { createUser } from '../src/auth/routes.js';
import { quickModels } from './helpers/models.js';
import { auth } from './helpers/app.js';
import { glucoseReasons } from '../src/ai/service.js';
import { GLUCOSE_FEATURES } from '@glucopal/ml';

let modelsDir;
beforeAll(async () => { modelsDir = await quickModels(); }, 180_000);

function setup(dir) {
  const db = openDb(':memory:');
  const today = DateTime.utc().toISODate();
  const { users } = seed(db, { today, timezone: 'UTC', retrain: false });
  const app = createApp({ db, registry: new ModelRegistry({ dir }) });
  return { db, app, users };
}

describe('GET /api/ai/predictions', () => {
  it('predicts each pending dose today with a level and reasons', async () => {
    const { db, app, users } = setup(modelsDir);
    const res = await request(app).get('/api/ai/predictions').set(auth(signToken(users.riya.id)));
    expect(res.status).toBe(200);
    const pendingToday = db.prepare("SELECT COUNT(*) AS n FROM doses WHERE user_id = ? AND status IN ('pending','snoozed') AND substr(scheduled_at,1,10) = ?")
      .get(users.riya.id, DateTime.utc().toISODate()).n;
    expect(res.body.doses).toHaveLength(pendingToday);
    for (const d of res.body.doses) {
      expect(['low', 'medium', 'high']).toContain(d.level);
      expect(d.prob).toBeGreaterThanOrEqual(0);
      expect(d.reasons.length).toBeGreaterThan(0);
      expect(d.predictionId).toBeTruthy();
    }
    expect(res.body.glucose.label).toMatch(/low|normal|high/);
    expect(res.body.glucose.source).toMatch(/model|rule/);
    expect(res.body.modelMissing).toBe(false);
  }, 60_000);

  it('does not duplicate the hourly glucose prediction', async () => {
    const { db, app, users } = setup(modelsDir);
    await request(app).get('/api/ai/predictions').set(auth(signToken(users.riya.id)));
    await request(app).get('/api/ai/predictions').set(auth(signToken(users.riya.id)));
    expect(db.prepare("SELECT COUNT(*) AS n FROM predictions WHERE kind = 'glucose' AND user_id = ?").get(users.riya.id).n).toBe(1);
  }, 60_000);

  it('works for a brand-new user with no history', async () => {
    const { db, app } = setup(modelsDir);
    const u = createUser(db, { email: 'new@t.app', password: 'password123', name: 'N', diabetesType: 'type1', timezone: 'UTC' });
    const res = await request(app).get('/api/ai/predictions').set(auth(signToken(u.id)));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ coldStart: true, doses: [], glucose: null });
  });

  it('falls back to rules when no models were trained', async () => {
    const { app, users } = setup(mkdtempSync(join(tmpdir(), 'empty-models-')));
    const res = await request(app).get('/api/ai/predictions').set(auth(signToken(users.riya.id)));
    expect(res.status).toBe(200);
    expect(res.body.modelMissing).toBe(true);
    expect(res.body.doses.every((d) => d.prob === null)).toBe(true);
  });

  it('does not forecast glucose from readings older than the 6-hour window', async () => {
    const { db, app } = setup(modelsDir);
    const u = createUser(db, { email: 'old@t.app', password: 'password123', name: 'O', diabetesType: 'type2', timezone: 'UTC' });
    db.prepare("INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, 62, 'other')").run(u.id, DateTime.utc().minus({ days: 10 }).toISO());
    const res = await request(app).get('/api/ai/predictions').set(auth(signToken(u.id)));
    expect(res.status).toBe(200);
    expect(res.body.glucose).toBeNull();
  });

  it('keeps rules working when a model file is broken', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'broken-models-'));
    cpSync(modelsDir, dir, { recursive: true });
    rmSync(join(dir, 'general', 'missed', 'meta.json'));
    const { db, app, users } = setup(dir);
    db.prepare("INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, 60, 'other')").run(users.riya.id, DateTime.utc().minus({ minutes: 10 }).toISO());
    const res = await request(app).get('/api/ai/predictions').set(auth(signToken(users.riya.id)));
    expect(res.status).toBe(200);
    expect(res.body.modelMissing).toBe(true);
    expect(res.body.glucose).toMatchObject({ label: 'low', source: 'rule' });
  });
});

describe('glucose reasons', () => {
  const x = (over) => GLUCOSE_FEATURES.map((n) => over[n] ?? 0);
  it('only calls readings steady when they are in range and not swinging', () => {
    expect(glucoseReasons(x({ last_mgdl: 120, delta_last: 5 }), 'normal')).toEqual(['Your recent readings have been steady']);
    expect(glucoseReasons(x({ last_mgdl: 62, delta_last: 0 }), 'normal')).toEqual(['Based on your recent readings']);
    expect(glucoseReasons(x({ last_mgdl: 150, delta_last: 60 }), 'normal')).toEqual(['Based on your recent readings']);
  });
});
