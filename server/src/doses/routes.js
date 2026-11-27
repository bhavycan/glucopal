import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';
import { localDayRange } from '../schedule.js';
import { respondToDose, SKIP_REASONS } from './respond.js';

export const DOSE_SELECT = `SELECT d.*, m.name AS m_name, m.form AS m_form, m.strength AS m_strength,
  m.dose_text AS m_dose_text, m.units AS m_units, m.insulin_type AS m_insulin_type
  FROM doses d JOIN medicines m ON m.id = d.medicine_id`;

export function toDose(row) {
  return {
    id: row.id,
    medicine: {
      id: row.medicine_id, name: row.m_name, form: row.m_form, strength: row.m_strength,
      doseText: row.m_dose_text, units: row.m_units, insulinType: row.m_insulin_type,
    },
    scheduledAt: row.scheduled_at,
    status: row.status,
    respondedAt: row.responded_at,
    skipReason: row.skip_reason,
    confirmedByScan: !!row.confirmed_by_scan,
    snoozedUntil: row.snoozed_until,
  };
}

export function getDose(db, userId, id) {
  const row = db.prepare(`${DOSE_SELECT} WHERE d.id = ? AND d.user_id = ?`).get(id, userId);
  return row ? toDose(row) : null;
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const dayQuery = z
  .object({ date: ymd.optional(), from: ymd.optional(), to: ymd.optional() })
  .refine((q) => !q.from || !q.to || (q.to >= q.from && DateTime.fromISO(q.to).diff(DateTime.fromISO(q.from), 'days').days <= 120), {
    path: ['to'], message: 'Choose a range of up to 120 days',
  });

const respondSchema = z.object({
  action: z.enum(['taken', 'skipped', 'snooze'], { message: 'Use taken, skipped or snooze' }),
  reason: z.enum(SKIP_REASONS, { message: 'Choose one of the listed reasons' }).optional(),
  confirmedByScan: z.boolean().optional(),
});

export function doseRoutes() {
  const r = Router();
  r.use('/doses', requireAuth);

  r.get('/doses', (req, res) => {
    const q = parse(dayQuery, req.query);
    const today = DateTime.now().setZone(req.user.timezone).toISODate();
    const first = q.from || q.date || today;
    const last = q.to || q.date || (q.from ? today : first);
    const [from] = localDayRange(first, req.user.timezone);
    const [, to] = localDayRange(last, req.user.timezone);
    const rows = req.app.locals.db
      .prepare(`${DOSE_SELECT} WHERE d.user_id = ? AND d.scheduled_at >= ? AND d.scheduled_at < ? ORDER BY d.scheduled_at, m.name`)
      .all(req.user.id, from, to);
    res.json(rows.map(toDose));
  });

  r.post('/doses/:id/respond', (req, res) => {
    const body = parse(respondSchema, req.body);
    res.json(respondToDose(req.app.locals.db, { doseId: Number(req.params.id), userId: req.user.id, ...body }));
  });
  return r;
}
