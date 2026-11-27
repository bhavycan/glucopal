import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, registerUser, auth } from './helpers/app.js';

const post = (app, token, body) => request(app).post('/api/glucose').set(auth(token))
  .send({ measuredAt: '2026-01-05T08:00:00Z', context: 'fasting', ...body });

describe('glucose API', () => {
  it('converts mmol/L to mg/dL', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const res = await post(app, token, { value: 6.2, unit: 'mmol/L' });
    expect(res.status).toBe(201);
    expect(res.body.mgDl).toBe(112);
    const list = await request(app).get('/api/glucose?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z').set(auth(token));
    expect(list.body).toHaveLength(1);
  });

  it('rejects implausible values', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const high = await post(app, token, { value: 2000, unit: 'mg/dL' });
    expect(high.status).toBe(400);
    expect(high.body.fields.value).toBeTruthy();
    expect((await post(app, token, { value: 5, unit: 'mg/dL' })).status).toBe(400);
  });
});
