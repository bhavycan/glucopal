import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, registerUser, auth } from './helpers/app.js';

describe('auth', () => {
  it('registers and returns the user from /api/me', async () => {
    const { app } = makeApp();
    const { token, user } = await registerUser(app, { email: 'riya@x.app' });
    const res = await request(app).get('/api/me').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('riya@x.app');
    expect(res.body).toEqual(user);
    expect(res.body).not.toHaveProperty('password_hash');
  });

  it('rejects a duplicate email with 409', async () => {
    const { app } = makeApp();
    await registerUser(app, { email: 'dup@x.app' });
    const res = await request(app).post('/api/auth/register')
      .send({ email: 'dup@x.app', password: 'password123', name: 'D', diabetesType: 'type1', timezone: 'UTC' });
    expect(res.status).toBe(409);
  });

  it('logs in and rejects a wrong password with 401', async () => {
    const { app } = makeApp();
    await registerUser(app, { email: 'log@x.app' });
    const ok = await request(app).post('/api/auth/login').send({ email: 'log@x.app', password: 'password123' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    const bad = await request(app).post('/api/auth/login').send({ email: 'log@x.app', password: 'nope-nope' });
    expect(bad.status).toBe(401);
  });

  it('rejects a short password with a field error', async () => {
    const { app } = makeApp();
    const res = await request(app).post('/api/auth/register')
      .send({ email: 's@x.app', password: 'short', name: 'S', diabetesType: 'type1', timezone: 'UTC' });
    expect(res.status).toBe(400);
    expect(res.body.fields.password).toBeTruthy();
  });

  it('rejects /api/me without a token', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/api/me')).status).toBe(401);
  });
});
