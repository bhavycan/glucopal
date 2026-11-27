import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import { makeApp, registerUser, auth } from './helpers/app.js';

const TZ = 'Asia/Kolkata';
const day = (n = 0) => DateTime.now().setZone(TZ).plus({ days: n }).toISODate();
const emb = (seed = 1) => Array.from({ length: 512 }, (_, i) => Math.sin(seed * 31 + i) / 16);
const embs = (n, seed = 1) => Array.from({ length: n }, (_, k) => emb(seed + k));
const thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

async function setup() {
  const { app, db } = makeApp();
  const { token } = await registerUser(app, { timezone: TZ });
  const res = await request(app).post('/api/prescriptions').set(auth(token)).send({
    doctorName: 'Dr. Mehta', startDate: day(), endDate: day(30),
    items: [
      { name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] },
      { name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
    ],
  });
  const [metformin, insulin] = res.body.medicines;
  return { app, db, token, metformin, insulin, prescriptionId: res.body.prescription.id };
}
const put = (app, token, id, body) => request(app).put(`/api/medicines/${id}/pill-samples`).set(auth(token)).send(body);
const samples = (app, token) => request(app).get('/api/pills/samples').set(auth(token));

describe('pill samples', () => {
  it('stores taught photos and lists them with the medicine', async () => {
    const { app, token, metformin } = await setup();
    const res = await put(app, token, metformin.id, { embeddings: embs(12), thumbs: Array(12).fill(thumb) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ medicineId: metformin.id, count: 12 });
    const list = await samples(app, token);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ medicineId: metformin.id, name: 'Metformin', strength: '500 mg' });
    expect(list.body[0].embeddings).toHaveLength(12);
    expect(list.body[0].embeddings[0]).toHaveLength(512);
    expect(list.body[0].embeddings[0][3]).toBeCloseTo(emb(1)[3], 4);
    expect(list.body[0].thumbs).toHaveLength(12);
  });

  it('replaces the photos when taught again', async () => {
    const { app, token, metformin } = await setup();
    await put(app, token, metformin.id, { embeddings: embs(12) });
    await put(app, token, metformin.id, { embeddings: embs(10, 50) });
    expect((await samples(app, token)).body[0].embeddings).toHaveLength(10);
  });

  it('needs 10 to 40 photos of 512 numbers each', async () => {
    const { app, token, metformin } = await setup();
    expect((await put(app, token, metformin.id, { embeddings: embs(9) })).body.fields.embeddings).toBe('Take at least 10 photos');
    expect((await put(app, token, metformin.id, { embeddings: embs(41) })).body.fields.embeddings).toBe('At most 40 photos');
    const short = embs(10); short[2] = short[2].slice(1);
    expect((await put(app, token, metformin.id, { embeddings: short })).status).toBe(400);
    const bad = embs(10); bad[0][5] = null;
    expect((await put(app, token, metformin.id, { embeddings: bad })).status).toBe(400);
  });

  it('accepts only small JPEG thumbnails', async () => {
    const { app, token, metformin } = await setup();
    expect((await put(app, token, metformin.id, { embeddings: embs(10), thumbs: Array(10).fill('data:image/png;base64,AAAA') })).status).toBe(400);
    expect((await put(app, token, metformin.id, { embeddings: embs(10), thumbs: Array(10).fill(thumb + 'A'.repeat(20_000)) })).status).toBe(400);
  });

  it('refuses insulin and other users\' medicines', async () => {
    const { app, token, metformin, insulin } = await setup();
    const res = await put(app, token, insulin.id, { embeddings: embs(10) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Insulin can't be scanned. Pill recognition is for tablets and capsules.");
    const other = await registerUser(app, { timezone: TZ });
    expect((await put(app, other.token, metformin.id, { embeddings: embs(10) })).status).toBe(404);
    expect((await request(app).delete(`/api/medicines/${metformin.id}/pill-samples`).set(auth(other.token))).status).toBe(404);
  });

  it('forgets photos on request', async () => {
    const { app, token, metformin } = await setup();
    await put(app, token, metformin.id, { embeddings: embs(10) });
    expect((await request(app).delete(`/api/medicines/${metformin.id}/pill-samples`).set(auth(token))).status).toBe(204);
    expect((await samples(app, token)).body).toEqual([]);
  });

  it('stops offering a medicine once its prescription is stopped (with history kept)', async () => {
    const { app, db, token, metformin, prescriptionId } = await setup();
    await put(app, token, metformin.id, { embeddings: embs(10) });
    db.prepare("UPDATE doses SET status = 'taken' WHERE id = (SELECT MIN(id) FROM doses WHERE medicine_id = ?)").run(metformin.id);
    expect((await request(app).delete(`/api/prescriptions/${prescriptionId}`).set(auth(token))).status).toBe(204);
    expect((await samples(app, token)).body).toEqual([]);
  });

  it('drops photos when a prescription without history is deleted', async () => {
    const { app, db, token, metformin, prescriptionId } = await setup();
    await put(app, token, metformin.id, { embeddings: embs(10) });
    await request(app).delete(`/api/prescriptions/${prescriptionId}`).set(auth(token));
    expect((await samples(app, token)).body).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM pill_samples').get().n).toBe(0);
  });

  it('needs a login', async () => {
    const { app } = await setup();
    expect((await request(app).get('/api/pills/samples')).status).toBe(401);
  });
});
