import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { makeApp } from './helpers/app.js';

describe('CORS for the Android app', () => {
  afterEach(() => { delete process.env.CORS_ORIGINS; });

  it('lets the Android WebView call the API', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost');
  });

  it('answers the preflight for a logged-in request', async () => {
    const { app } = makeApp();
    const res = await request(app).options('/api/doses').set('Origin', 'capacitor://localhost')
      .set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('capacitor://localhost');
    expect(res.headers['access-control-allow-headers']).toMatch(/Authorization/);
    expect(res.headers['access-control-allow-methods']).toMatch(/DELETE/);
  });

  it('does not open the API to other websites', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('accepts extra origins from CORS_ORIGINS', async () => {
    process.env.CORS_ORIGINS = 'https://glucopal.example, http://192.168.1.5:5173';
    const { app } = makeApp();
    const res = await request(app).get('/api/health').set('Origin', 'http://192.168.1.5:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://192.168.1.5:5173');
  });
});
