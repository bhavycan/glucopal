import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, userWithDose, auth } from './helpers/app.js';
import { signToken } from '../src/auth/middleware.js';

describe('GET /api/doses?from&to', () => {
  it('returns doses across a range of local days', async () => {
    const { db, app } = makeApp();
    const { user } = userWithDose(db, { times: ['08:00', '20:00'] });
    const res = await request(app).get('/api/doses?from=2026-01-01&to=2026-01-31').set(auth(signToken(user.id)));
    expect(res.status).toBe(200);
    expect(res.body.map((d) => d.scheduledAt)).toEqual(['2026-01-05T08:00:00.000Z', '2026-01-05T20:00:00.000Z']);
  });

  it('rejects a range longer than 120 days', async () => {
    const { db, app } = makeApp();
    const { user } = userWithDose(db);
    const res = await request(app).get('/api/doses?from=2025-01-01&to=2026-01-31').set(auth(signToken(user.id)));
    expect(res.status).toBe(400);
  });
});
