import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';
import { materializeDoses } from '../schedule.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine((d) => DateTime.fromISO(d).isValid, 'Not a real date');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 08:00');

const item = z
  .object({
    name: z.string().trim().min(1, 'Enter the medicine name').max(80),
    form: z.enum(['tablet', 'capsule', 'insulin'], { message: 'Choose tablet, capsule or insulin' }),
    strength: z.string().trim().max(40).optional(),
    doseText: z.string().trim().max(60).optional(),
    insulinType: z.enum(['rapid', 'long']).optional(),
    units: z.number().positive('Units must be above 0').max(200).optional(),
    times: z
      .array(hhmm)
      .min(1, 'Add at least one time')
      .max(8)
      .refine((t) => new Set(t).size === t.length, 'Each time can appear only once'),
  })
  .superRefine((v, ctx) => {
    if (v.form === 'insulin' && v.units == null) ctx.addIssue({ code: 'custom', path: ['units'], message: 'Enter the insulin units' });
    if (v.form === 'insulin' && !v.insulinType) ctx.addIssue({ code: 'custom', path: ['insulinType'], message: 'Choose rapid or long-acting' });
  });

export const prescriptionSchema = z
  .object({
    doctorName: z.string().trim().max(80).optional(),
    issuedOn: isoDate.optional(),
    startDate: isoDate,
    endDate: isoDate,
    items: z.array(item).min(1, 'Add at least one medicine').max(20),
  })
  .refine((p) => p.endDate >= p.startDate, { path: ['endDate'], message: 'End date must be on or after the start date' });

export function toMedicine(m) {
  return {
    id: m.id,
    prescriptionId: m.prescription_id,
    name: m.name,
    form: m.form,
    strength: m.strength,
    doseText: m.dose_text,
    insulinType: m.insulin_type,
    units: m.units,
    times: JSON.parse(m.times_json),
  };
}

/** Create a prescription with its medicines and the next 14 days of doses. */
export function createPrescription(db, userId, data, now = DateTime.utc()) {
  const created = db.transaction(() => {
    const p = db
      .prepare('INSERT INTO prescriptions (user_id, doctor_name, issued_on, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, data.doctorName ?? null, data.issuedOn ?? null, data.startDate, data.endDate, now.toUTC().toISO());
    const insert = db.prepare(
      `INSERT INTO medicines (prescription_id, user_id, name, form, strength, dose_text, insulin_type, units, times_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const it of data.items) {
      insert.run(p.lastInsertRowid, userId, it.name, it.form, it.strength ?? null, it.doseText ?? null,
        it.form === 'insulin' ? it.insulinType : null, it.form === 'insulin' ? it.units : null, JSON.stringify([...it.times].sort()));
    }
    return p.lastInsertRowid;
  })();
  materializeDoses(db, userId, now.toUTC().toISO(), now.plus({ days: 14 }).toUTC().toISO());
  return getPrescription(db, userId, created);
}

function getPrescription(db, userId, id) {
  const p = db.prepare('SELECT * FROM prescriptions WHERE id = ? AND user_id = ?').get(id, userId);
  if (!p) return null;
  const medicines = db.prepare('SELECT * FROM medicines WHERE prescription_id = ? ORDER BY id').all(id).map(toMedicine);
  return {
    prescription: { id: p.id, doctorName: p.doctor_name, issuedOn: p.issued_on, startDate: p.start_date, endDate: p.end_date, stoppedAt: p.stopped_at },
    medicines,
  };
}

export function prescriptionRoutes() {
  const r = Router();
  r.use('/prescriptions', requireAuth);

  r.post('/prescriptions', (req, res) => {
    const data = parse(prescriptionSchema, req.body);
    res.status(201).json(createPrescription(req.app.locals.db, req.user.id, data));
  });

  r.get('/prescriptions', (req, res) => {
    const db = req.app.locals.db;
    const today = DateTime.now().setZone(req.user.timezone).toISODate();
    const rows = db.prepare('SELECT id FROM prescriptions WHERE user_id = ? ORDER BY start_date DESC, id DESC').all(req.user.id);
    res.json(rows.map((row) => {
      const p = getPrescription(db, req.user.id, row.id);
      return { ...p.prescription, active: !p.prescription.stoppedAt && p.prescription.endDate >= today, medicines: p.medicines };
    }));
  });

  // "Stop" a prescription: history is kept for the personal model; future pending doses are removed.
  r.delete('/prescriptions/:id', (req, res) => {
    const db = req.app.locals.db;
    const p = db.prepare('SELECT * FROM prescriptions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!p) throw new HttpError(404, 'Prescription not found');
    const now = DateTime.utc().toISO();
    db.transaction(() => {
      db.prepare(
        `DELETE FROM doses WHERE status IN ('pending','snoozed') AND scheduled_at > ?
         AND medicine_id IN (SELECT id FROM medicines WHERE prescription_id = ?)`,
      ).run(now, p.id);
      const hasHistory = db.prepare(
        'SELECT 1 FROM doses WHERE medicine_id IN (SELECT id FROM medicines WHERE prescription_id = ?) LIMIT 1',
      ).get(p.id);
      if (hasHistory) {
        db.prepare('UPDATE prescriptions SET stopped_at = ? WHERE id = ?').run(now, p.id);
      } else {
        db.prepare('DELETE FROM prescriptions WHERE id = ?').run(p.id);
      }
    })();
    res.status(204).end();
  });
  return r;
}
