import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';

export const MGDL_PER_MMOL = 18;
export const GLUCOSE_MIN = 20;
export const GLUCOSE_MAX = 600;
export const LOW = 70;
export const HIGH = 180;

const isoInstant = z.string().refine((s) => DateTime.fromISO(s, { setZone: true }).isValid, 'Not a valid time');

const readingSchema = z
  .object({
    measuredAt: isoInstant,
    value: z.number({ message: 'Enter a number' }),
    unit: z.enum(['mg/dL', 'mmol/L']).default('mg/dL'),
    context: z.enum(['fasting', 'before_meal', 'after_meal', 'bedtime', 'other']).default('other'),
  })
  .transform((v) => ({ ...v, mgDl: Math.round(v.unit === 'mmol/L' ? v.value * MGDL_PER_MMOL : v.value) }))
  .refine((v) => v.mgDl >= GLUCOSE_MIN && v.mgDl <= GLUCOSE_MAX, {
    path: ['value'],
    message: 'That reading looks wrong. Check the number and the unit (mg/dL or mmol/L).',
  });

const rangeSchema = z.object({ from: isoInstant.optional(), to: isoInstant.optional() });

const toReading = (r) => ({ id: r.id, measuredAt: r.measured_at, mgDl: r.mg_dl, context: r.context });

export function glucoseRoutes() {
  const r = Router();
  r.use('/glucose', requireAuth);

  r.post('/glucose', (req, res) => {
    const v = parse(readingSchema, req.body);
    const at = DateTime.fromISO(v.measuredAt, { setZone: true }).toUTC().toISO();
    const db = req.app.locals.db;
    const info = db.prepare('INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, ?, ?)')
      .run(req.user.id, at, v.mgDl, v.context);
    res.status(201).json(toReading(db.prepare('SELECT * FROM glucose_readings WHERE id = ?').get(info.lastInsertRowid)));
  });

  r.get('/glucose', (req, res) => {
    const q = parse(rangeSchema, req.query);
    const from = q.from ? DateTime.fromISO(q.from, { setZone: true }).toUTC().toISO() : '0000';
    const to = q.to ? DateTime.fromISO(q.to, { setZone: true }).toUTC().toISO() : '9999';
    const rows = req.app.locals.db
      .prepare('SELECT * FROM glucose_readings WHERE user_id = ? AND measured_at >= ? AND measured_at < ? ORDER BY measured_at')
      .all(req.user.id, from, to);
    res.json(rows.map(toReading));
  });
  return r;
}
