import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { existsSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { ModelRegistry } from '../src/ai/models.js';
import { retrainUser } from '../src/ai/retrain.js';
import { predictForUser } from '../src/ai/service.js';
import { getLeadMinutes, dueReminders } from '../src/reminders/scheduler.js';
import { signToken } from '../src/auth/middleware.js';
import { quickModels } from './helpers/models.js';
import { auth } from './helpers/app.js';

let base;
beforeAll(async () => { base = await quickModels(); }, 180_000);

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'gp-reg-'));
  cpSync(base, dir, { recursive: true });
  const db = openDb(':memory:');
  const { users } = seed(db, { today: DateTime.utc().toISODate(), timezone: 'UTC' });
  const registry = new ModelRegistry({ dir });
  return { db, users, registry, app: createApp({ db, registry }) };
}

describe('retraining', () => {
  it('personalises a user, saves a report and refuses a second run at the same time', async () => {
    const { db, users, registry, app } = setup();
    const token = auth(signToken(users.riya.id));
    const first = retrainUser(db, registry, users.riya.id);
    await expect(retrainUser(db, registry, users.riya.id)).rejects.toMatchObject({ status: 409 });
    await first;
    const res = await request(app).post('/api/ai/retrain').set(token);
    expect(res.status).toBe(200);
    const ok = res.body;
    expect(ok.coldStart).toBe(false);
    expect(['general', 'personal']).toContain(ok.chosen.missed);
    expect(existsSync(join(registry.userDir(users.riya.id), 'report.json'))).toBe(true);
    const models = await registry.forUser(users.riya.id);
    expect(models.chosen.missed).toBe(ok.chosen.missed);
  }, 120_000);

  it('demo day: Riya\'s evening dose today is flagged', async () => {
    const { db, users, registry } = setup();
    await retrainUser(db, registry, users.riya.id);
    const p = await predictForUser(db, registry, users.riya.id, DateTime.utc().startOf('day').plus({ hours: 12 }).toISO());
    const evening = p.doses.find((d) => db.prepare('SELECT scheduled_at FROM doses WHERE id = ?').get(d.doseId).scheduled_at.endsWith('T21:00:00.000Z'));
    expect(['medium', 'high']).toContain(evening.level);
    expect(evening.reasons.join(' ')).toMatch(/missed your last dose|evening|stressed|slept less/i);
  }, 120_000);
});

describe('risk-based reminders', () => {
  it('sends the reminder 15 minutes early for a high-risk dose', () => {
    expect(getLeadMinutes({ riskLevel: 'high' })).toBe(15);
    expect(getLeadMinutes({ riskLevel: 'medium' })).toBe(0);
    expect(getLeadMinutes({})).toBe(0);
  });

  it('uses the stored prediction when deciding what is due', () => {
    const { db, users } = setup();
    const dose = db.prepare("SELECT id, scheduled_at FROM doses WHERE user_id = ? AND status = 'pending' ORDER BY scheduled_at DESC LIMIT 1").get(users.riya.id);
    db.prepare("INSERT INTO predictions (user_id, kind, dose_id, made_at, horizon_end, label, source) VALUES (?, 'dose', ?, ?, ?, 'high', 'model')")
      .run(users.riya.id, dose.id, dose.scheduled_at, dose.scheduled_at);
    const at = DateTime.fromISO(dose.scheduled_at, { zone: 'utc' }).minus({ minutes: 15 });
    expect(dueReminders(db, at).map((r) => r.dose.id)).toContain(dose.id);
    expect(dueReminders(db, at.minus({ minutes: 1 })).map((r) => r.dose.id)).not.toContain(dose.id);
  });
});
