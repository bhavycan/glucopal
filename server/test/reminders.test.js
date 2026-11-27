import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, userWithDose, auth } from './helpers/app.js';
import { dueReminders, tick } from '../src/reminders/scheduler.js';
import { respondToDose } from '../src/doses/respond.js';
import { signToken } from '../src/auth/middleware.js';

function fakeSender({ failWith } = {}) {
  const sent = [];
  return { sent, async send(sub, payload) { if (failWith) { const e = new Error('gone'); e.statusCode = failWith; throw e; } sent.push({ sub, payload }); } };
}
function subscribe(db, userId, endpoint = 'https://push.example/1') {
  db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, keys_json) VALUES (?, ?, ?)').run(userId, endpoint, '{"p256dh":"x","auth":"y"}');
}

describe('reminders', () => {
  it('sends one due reminder at dose time and not again', async () => {
    const { db } = makeApp();
    const { user, at } = userWithDose(db);
    subscribe(db, user.id);
    const sender = fakeSender();
    expect(dueReminders(db, at.minus({ minutes: 1 }))).toHaveLength(0);
    await tick(db, sender, at);
    await tick(db, sender, at.plus({ minutes: 1 }));
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].payload).toMatchObject({ title: 'Time for Metformin 1 tablet', body: 'Did you take it?', actions: ['taken', 'snooze', 'skipped'] });
  });

  it('sends one follow-up when still pending after 30 minutes', async () => {
    const { db } = makeApp();
    const { user, at } = userWithDose(db);
    subscribe(db, user.id);
    const sender = fakeSender();
    await tick(db, sender, at);
    await tick(db, sender, at.plus({ minutes: 30 }));
    await tick(db, sender, at.plus({ minutes: 31 }));
    expect(sender.sent.map((s) => s.payload.kind)).toEqual(['due', 'followup']);
  });

  it('reminds again when a snooze ends', async () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    subscribe(db, user.id);
    const sender = fakeSender();
    await tick(db, sender, at);
    respondToDose(db, { doseId, userId: user.id, action: 'snooze', now: at });
    await tick(db, sender, at.plus({ minutes: 14 }));
    expect(sender.sent).toHaveLength(1);
    await tick(db, sender, at.plus({ minutes: 15 }));
    expect(sender.sent).toHaveLength(2);
  });

  it('shows due doses through the API for users without push', async () => {
    const { db, app } = makeApp();
    const { user, doseId } = userWithDose(db);
    const res = await request(app).get('/api/doses/due').set(auth(signToken(user.id)));
    expect(res.status).toBe(200);
    expect(res.body.map((d) => d.id)).toEqual([doseId]);
  });

  it('deletes a subscription the push service says is gone', async () => {
    const { db } = makeApp();
    const { user, at } = userWithDose(db);
    subscribe(db, user.id);
    await tick(db, fakeSender({ failWith: 410 }), at);
    expect(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n).toBe(0);
  });

  it('marks long-unanswered doses unconfirmed during a tick', async () => {
    const { db } = makeApp();
    const { doseId, at } = userWithDose(db);
    await tick(db, fakeSender(), at.plus({ minutes: 61 }));
    expect(db.prepare('SELECT status FROM doses WHERE id = ?').get(doseId).status).toBe('unconfirmed');
  });
});

describe('push routes', () => {
  it('stores a subscription for the user', async () => {
    const { db, app } = makeApp();
    const { user } = userWithDose(db);
    const res = await request(app).post('/api/push/subscribe').set(auth(signToken(user.id)))
      .send({ endpoint: 'https://push.example/abc', keys: { p256dh: 'k', auth: 'a' } });
    expect(res.status).toBe(201);
    expect(db.prepare('SELECT user_id FROM push_subscriptions').get().user_id).toBe(user.id);
  });
});
