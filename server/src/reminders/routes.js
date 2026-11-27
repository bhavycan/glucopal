import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';
import { DOSE_SELECT, toDose } from '../doses/routes.js';

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export function reminderRoutes() {
  const r = Router();

  r.get('/push/vapid-public-key', (req, res) => {
    const key = req.app.locals.push?.publicKey;
    if (!key) throw new HttpError(503, 'Push is not configured');
    res.json({ publicKey: key });
  });

  r.post('/push/subscribe', requireAuth, (req, res) => {
    const { endpoint, keys } = parse(subSchema, req.body);
    req.app.locals.db
      .prepare(
        `INSERT INTO push_subscriptions (user_id, endpoint, keys_json) VALUES (?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, keys_json = excluded.keys_json`,
      )
      .run(req.user.id, endpoint, JSON.stringify(keys));
    res.status(201).json({ ok: true });
  });

  r.delete('/push/subscribe', requireAuth, (req, res) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().url() }), req.body);
    req.app.locals.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, req.user.id);
    res.status(204).end();
  });

  // Banner fallback: doses due now that still need an answer.
  r.get('/doses/due', requireAuth, (req, res) => {
    const now = DateTime.utc().toISO();
    const rows = req.app.locals.db
      .prepare(
        `${DOSE_SELECT} WHERE d.user_id = ? AND ((d.status = 'pending' AND d.scheduled_at <= ?)
          OR (d.status = 'snoozed' AND d.snoozed_until <= ?)) ORDER BY d.scheduled_at`,
      )
      .all(req.user.id, now, now);
    res.json(rows.map(toDose));
  });
  return r;
}
