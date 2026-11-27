import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { PILL } from '@glucopal/ml';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';

const embedding = z.array(z.number().finite(), { message: 'Each photo must be a list of numbers' })
  .length(PILL.EMBED_DIM, `Each photo must have ${PILL.EMBED_DIM} numbers`);
const thumb = z.string().startsWith('data:image/jpeg;base64,', 'Thumbnails must be JPEG data URLs').max(20_000, 'Thumbnail too large');

const samplesSchema = z.object({
  embeddings: z.array(embedding)
    .min(PILL.MIN_SAMPLES, `Take at least ${PILL.MIN_SAMPLES} photos`)
    .max(PILL.MAX_SAMPLES, `At most ${PILL.MAX_SAMPLES} photos`),
  thumbs: z.array(thumb).max(PILL.MAX_SAMPLES).optional(),
});

const round = (v) => Math.round(v * 1e5) / 1e5;

function ownMedicine(db, userId, id) {
  const m = db.prepare('SELECT * FROM medicines WHERE id = ? AND user_id = ?').get(id, userId);
  if (!m) throw new HttpError(404, 'Medicine not found');
  return m;
}

/** Photos the user taught for pill recognition, stored as MobileNet embeddings (plus tiny thumbnails). */
export function pillRoutes() {
  const r = Router();
  r.use(['/medicines', '/pills'], requireAuth);

  r.put('/medicines/:id/pill-samples', (req, res) => {
    const { db } = req.app.locals;
    const m = ownMedicine(db, req.user.id, Number(req.params.id));
    if (m.form === 'insulin') throw new HttpError(400, "Insulin can't be scanned. Pill recognition is for tablets and capsules.");
    const { embeddings, thumbs = [] } = parse(samplesSchema, req.body);
    const insert = db.prepare('INSERT INTO pill_samples (user_id, medicine_id, embedding_json, thumb) VALUES (?, ?, ?, ?)');
    db.transaction(() => {
      db.prepare('DELETE FROM pill_samples WHERE medicine_id = ?').run(m.id);
      embeddings.forEach((e, i) => insert.run(req.user.id, m.id, JSON.stringify(e.map(round)), thumbs[i] ?? null));
    })();
    res.json({ medicineId: m.id, count: embeddings.length });
  });

  r.delete('/medicines/:id/pill-samples', (req, res) => {
    const { db } = req.app.locals;
    const m = ownMedicine(db, req.user.id, Number(req.params.id));
    db.prepare('DELETE FROM pill_samples WHERE medicine_id = ?').run(m.id);
    res.status(204).end();
  });

  // Only medicines on a current prescription can be recognised.
  r.get('/pills/samples', (req, res) => {
    const { db } = req.app.locals;
    const today = DateTime.now().setZone(req.user.timezone).toISODate();
    const rows = db.prepare(
      `SELECT s.medicine_id, s.embedding_json, s.thumb, m.name, m.strength
       FROM pill_samples s JOIN medicines m ON m.id = s.medicine_id JOIN prescriptions p ON p.id = m.prescription_id
       WHERE s.user_id = ? AND p.stopped_at IS NULL AND p.end_date >= ?
       ORDER BY m.name, s.medicine_id, s.id`,
    ).all(req.user.id, today);
    const byMed = new Map();
    for (const row of rows) {
      if (!byMed.has(row.medicine_id)) byMed.set(row.medicine_id, { medicineId: row.medicine_id, name: row.name, strength: row.strength, embeddings: [], thumbs: [] });
      const g = byMed.get(row.medicine_id);
      g.embeddings.push(JSON.parse(row.embedding_json));
      if (row.thumb) g.thumbs.push(row.thumb);
    }
    res.json([...byMed.values()]);
  });
  return r;
}
