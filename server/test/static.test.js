import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

describe('serving the built web app (one-service deploy, e.g. Render)', () => {
  let app;
  beforeAll(() => {
    const dir = mkdtempSync(join(tmpdir(), 'glucopal-dist-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>GlucoPal</title>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    app = createApp({ db: openDb(':memory:'), staticDir: dir });
  });

  it('serves the app at /', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>GlucoPal</title>');
  });

  it('serves built files', async () => {
    const res = await request(app).get('/assets/app.js');
    expect(res.status).toBe(200);
    expect(res.text).toBe('console.log(1)');
  });

  it('answers app routes like /today with the app, so a page refresh works', async () => {
    const res = await request(app).get('/today?dose=3');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>GlucoPal</title>');
  });

  it('gives a real 404 for a missing file, not the app', async () => {
    const res = await request(app).get('/assets/missing.js');
    expect(res.status).toBe(404);
  });

  it('keeps the API in charge of /api', async () => {
    expect((await request(app).get('/api/health')).body).toEqual({ ok: true });
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('serves no web app when no folder is given (API-only, as in dev)', async () => {
    const res = await request(createApp({ db: openDb(':memory:') })).get('/');
    expect(res.status).toBe(404);
  });
});
