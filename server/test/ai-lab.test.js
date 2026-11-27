import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { ModelRegistry } from '../src/ai/models.js';
import { createUser } from '../src/auth/routes.js';
import { signToken } from '../src/auth/middleware.js';
import { auth } from './helpers/app.js';

function setup(dir) {
  const db = openDb(':memory:');
  const app = createApp({ db, registry: new ModelRegistry({ dir }) });
  const u = createUser(db, { email: 'lab@t.app', password: 'password123', name: 'Lab', diabetesType: 'type1', timezone: 'UTC' });
  return { app, u };
}

describe('GET /api/ai/lab', () => {
  it('returns general: null before pretraining', async () => {
    const { app, u } = setup(mkdtempSync(join(tmpdir(), 'empty-models-')));
    const res = await request(app).get('/api/ai/lab').set(auth(signToken(u.id)));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ general: null, personal: null, coldStart: true, daysOfData: 0 });
    expect(typeof res.body.backend).toBe('string');
    expect(res.body.pillCheck).toBeNull();
    expect(res.body.habits).toBeNull();
  });

  it('returns the training report and the user report', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-models-'));
    writeFileSync(join(dir, 'report.json'), JSON.stringify({ backend: 'tfjs-node', missed: { chosen: 'logistic' } }));
    const { app, u } = setup(dir);
    mkdirSync(join(dir, `user-${u.id}`));
    writeFileSync(join(dir, `user-${u.id}`, 'report.json'), JSON.stringify({ feedback: { rated: 2, correct: 1 } }));
    const res = await request(app).get('/api/ai/lab').set(auth(signToken(u.id)));
    expect(res.body.general.missed.chosen).toBe('logistic');
    expect(res.body.personal.feedback).toEqual({ rated: 2, correct: 1 });
    expect(res.body.backend).toBe('tfjs-node');
  });

  it('includes the NLM pill check when it has been run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-pill-'));
    writeFileSync(join(dir, 'pill-check.json'), JSON.stringify({ accuracy: 0.375, n: 8, unknownRejected: 1, unknownN: 16 }));
    const { app, u } = setup(dir);
    const res = await request(app).get('/api/ai/lab').set(auth(signToken(u.id)));
    expect(res.body.pillCheck).toEqual({ accuracy: 0.375, n: 8, unknownRejected: 1, unknownN: 16 });
  });

  it('needs a login', async () => {
    const { app } = setup(mkdtempSync(join(tmpdir(), 'empty-models-')));
    expect((await request(app).get('/api/ai/lab')).status).toBe(401);
  });
});
