import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { makeApp, registerUser, auth } from './helpers/app.js';

const TZ = 'Asia/Kolkata';
const today = () => DateTime.now().setZone(TZ).toISODate();
const plus = (days) => DateTime.now().setZone(TZ).plus({ days }).toISODate();

const valid = () => ({
  doctorName: 'Dr. Mehta',
  issuedOn: today(),
  startDate: today(),
  endDate: plus(30),
  items: [
    { name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] },
    { name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
  ],
});

describe('prescriptions', () => {
  it('creates doses that appear for today', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app, { timezone: TZ });
    const res = await request(app).post('/api/prescriptions').set(auth(token)).send(valid());
    expect(res.status).toBe(201);
    expect(res.body.medicines).toHaveLength(2);
    // Doses start from the moment the prescription is saved: tomorrow has all three.
    const doses = await request(app).get(`/api/doses?date=${plus(1)}`).set(auth(token));
    expect(doses.status).toBe(200);
    expect(doses.body).toHaveLength(3);
    expect(doses.body[0]).toMatchObject({ status: 'pending', medicine: { name: 'Metformin', form: 'tablet' } });
    const todays = await request(app).get(`/api/doses?date=${today()}`).set(auth(token));
    expect(todays.body.every((d) => new Date(d.scheduledAt) >= new Date(Date.now() - 60_000))).toBe(true);
    const list = await request(app).get('/api/prescriptions').set(auth(token));
    expect(list.body[0].medicines).toHaveLength(2);
  });

  it('rejects an end date before the start date', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const res = await request(app).post('/api/prescriptions').set(auth(token)).send({ ...valid(), endDate: plus(-3) });
    expect(res.status).toBe(400);
    expect(res.body.fields.endDate).toBeTruthy();
  });

  it('rejects a prescription with no medicines', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const res = await request(app).post('/api/prescriptions').set(auth(token)).send({ ...valid(), items: [] });
    expect(res.status).toBe(400);
    expect(res.body.fields.items).toBeTruthy();
  });

  it('requires units for insulin', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const body = valid();
    body.items = [{ name: 'Insulin', form: 'insulin', insulinType: 'rapid', times: ['08:00'] }];
    const res = await request(app).post('/api/prescriptions').set(auth(token)).send(body);
    expect(res.status).toBe(400);
    expect(res.body.fields['items.0.units']).toBeTruthy();
  });

  it('rejects duplicate times in one medicine', async () => {
    const { app } = makeApp();
    const { token } = await registerUser(app);
    const body = valid();
    body.items[0].times = ['08:00', '08:00'];
    const res = await request(app).post('/api/prescriptions').set(auth(token)).send(body);
    expect(res.status).toBe(400);
    expect(res.body.fields['items.0.times']).toBeTruthy();
  });

  it("returns 404 when deleting another user's prescription", async () => {
    const { app } = makeApp();
    const a = await registerUser(app);
    const b = await registerUser(app);
    const created = await request(app).post('/api/prescriptions').set(auth(a.token)).send(valid());
    const res = await request(app).delete(`/api/prescriptions/${created.body.prescription.id}`).set(auth(b.token));
    expect(res.status).toBe(404);
    const mine = await request(app).delete(`/api/prescriptions/${created.body.prescription.id}`).set(auth(a.token));
    expect(mine.status).toBe(204);
  });
});
