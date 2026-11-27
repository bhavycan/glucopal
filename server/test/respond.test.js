import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, userWithDose, auth } from './helpers/app.js';
import { respondToDose, markUnconfirmed } from '../src/doses/respond.js';
import { signToken } from '../src/auth/middleware.js';

describe('respondToDose', () => {
  it('marks a dose taken within 60 minutes as taken', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    const d = respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at.plus({ minutes: 10 }) });
    expect(d.status).toBe('taken');
    expect(d.respondedAt).toBe(at.plus({ minutes: 10 }).toISO());
  });

  it('marks a dose taken after 60 minutes as taken_late', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    expect(respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at.plus({ minutes: 90 }) }).status).toBe('taken_late');
  });

  it('snoozes for 15 minutes', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    const d = respondToDose(db, { doseId, userId: user.id, action: 'snooze', now: at });
    expect(d.status).toBe('snoozed');
    expect(d.snoozedUntil).toBe(at.plus({ minutes: 15 }).toISO());
  });

  it('stores the skip reason', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    const d = respondToDose(db, { doseId, userId: user.id, action: 'skipped', reason: 'ran_out', now: at });
    expect(d).toMatchObject({ status: 'skipped', skipReason: 'ran_out' });
  });

  it('flips pending doses to unconfirmed after 60 minutes but leaves answered ones', () => {
    const { db } = makeApp();
    const a = userWithDose(db);
    const b = userWithDose(db);
    respondToDose(db, { doseId: b.doseId, userId: b.user.id, action: 'taken', now: b.at });
    expect(markUnconfirmed(db, a.at.plus({ minutes: 59 }))).toBe(0);
    expect(markUnconfirmed(db, a.at.plus({ minutes: 61 }))).toBe(1);
    expect(db.prepare('SELECT status FROM doses WHERE id = ?').get(a.doseId).status).toBe('unconfirmed');
    expect(db.prepare('SELECT status FROM doses WHERE id = ?').get(b.doseId).status).toBe('taken');
  });

  it('uses snoozed_until for snoozed doses', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    respondToDose(db, { doseId, userId: user.id, action: 'snooze', now: at.plus({ minutes: 50 }) });
    expect(markUnconfirmed(db, at.plus({ minutes: 70 }))).toBe(0);
    expect(markUnconfirmed(db, at.plus({ minutes: 50 + 15 + 61 }))).toBe(1);
  });

  it('accepts a late answer to an unconfirmed dose', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    markUnconfirmed(db, at.plus({ minutes: 61 }));
    expect(respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at.plus({ minutes: 120 }) }).status).toBe('taken_late');
  });

  it('lets a final answer be corrected but keeps the first taken time on a repeat tap', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at.plus({ minutes: 5 }) });
    const again = respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at.plus({ minutes: 70 }) });
    expect(again.status).toBe('taken');
    expect(again.respondedAt).toBe(at.plus({ minutes: 5 }).toISO());
    expect(respondToDose(db, { doseId, userId: user.id, action: 'skipped', reason: 'forgot', now: at.plus({ minutes: 80 }) }).status).toBe('skipped');
  });

  it('does not snooze an answered dose', () => {
    const { db } = makeApp();
    const { user, doseId, at } = userWithDose(db);
    respondToDose(db, { doseId, userId: user.id, action: 'taken', now: at });
    expect(() => respondToDose(db, { doseId, userId: user.id, action: 'snooze', now: at })).toThrow(/already/);
  });
});

describe('POST /api/doses/:id/respond', () => {
  it('rejects an unknown skip reason', async () => {
    const { db, app } = makeApp();
    const { user, doseId } = userWithDose(db);
    const res = await request(app).post(`/api/doses/${doseId}/respond`).set(auth(signToken(user.id)))
      .send({ action: 'skipped', reason: 'aliens' });
    expect(res.status).toBe(400);
    expect(res.body.fields.reason).toBeTruthy();
  });

  it("returns 404 for another user's dose", async () => {
    const { db, app } = makeApp();
    const a = userWithDose(db);
    const b = userWithDose(db);
    const res = await request(app).post(`/api/doses/${a.doseId}/respond`).set(auth(signToken(b.user.id))).send({ action: 'taken' });
    expect(res.status).toBe(404);
  });

  it('records a taken dose confirmed by scan', async () => {
    const { db, app } = makeApp();
    const { user, doseId } = userWithDose(db);
    const res = await request(app).post(`/api/doses/${doseId}/respond`).set(auth(signToken(user.id)))
      .send({ action: 'taken', confirmedByScan: true });
    expect(res.status).toBe(200);
    expect(res.body.confirmedByScan).toBe(true);
  });
});
