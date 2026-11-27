import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { loadHistory } from './history.js';
import { buildInsights } from './insights.js';
import { resolveOutcomes } from './outcomes.js';
import { retrainUser } from './retrain.js';
import { requireAuth } from '../auth/middleware.js';
import { predictForUser } from './service.js';
import { getTfBackendName, labelledDays, habitProfiles, PERSONAL_MIN_DAYS } from '@glucopal/ml';

export function aiRoutes() {
  const r = Router();
  r.use(['/ai', '/predictions'], requireAuth);

  r.get('/ai/predictions', async (req, res, next) => {
    try {
      const db = req.app.locals.db;
      const out = await predictForUser(db, req.app.locals.registry, req.user.id);
      res.json({ ...out, toRate: predictionToRate(db, req.user.id) });
    } catch (e) {
      next(e);
    }
  });

  r.get('/ai/insights', async (req, res, next) => {
    try {
      const db = req.app.locals.db;
      const prediction = await predictForUser(db, req.app.locals.registry, req.user.id);
      res.json(buildInsights(loadHistory(db, req.user.id), prediction));
    } catch (e) {
      next(e);
    }
  });

  // Everything the AI Lab screen shows: how the general models were trained and how this user's compare.
  r.get('/ai/lab', (req, res) => {
    const { db, registry } = req.app.locals;
    const general = registry.report();
    const history = loadHistory(db, req.user.id);
    const daysOfData = labelledDays(history);
    res.json({
      general,
      personal: registry.userReport(req.user.id),
      coldStart: daysOfData < PERSONAL_MIN_DAYS,
      daysOfData,
      backend: general?.backend || getTfBackendName(),
      pillCheck: registry.pillCheck?.() ?? null,
      habits: habitProfiles(history),
    });
  });

  r.post('/ai/retrain', async (req, res, next) => {
    try {
      res.json(await retrainUser(req.app.locals.db, req.app.locals.registry, req.user.id));
    } catch (e) {
      next(e);
    }
  });

  r.post('/predictions/:id/feedback', (req, res) => {
    const { happened } = parse(z.object({ happened: z.boolean({ message: 'Answer yes or no' }) }), req.body);
    const db = req.app.locals.db;
    const p = db.prepare('SELECT id FROM predictions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!p) throw new HttpError(404, 'Prediction not found');
    db.prepare('UPDATE predictions SET feedback = ? WHERE id = ?').run(happened ? 'happened' : 'did_not_happen', p.id);
    res.json({ ok: true });
  });
  return r;
}

/** The latest glucose prediction whose window has passed and that the user hasn't rated yet. */
export function predictionToRate(db, userId, now = DateTime.utc()) {
  resolveOutcomes(db, now);
  const row = db.prepare(
    `SELECT id, made_at, label, outcome FROM predictions WHERE user_id = ? AND kind = 'glucose' AND feedback IS NULL
     AND horizon_end <= ? AND label IN ('low','high') ORDER BY made_at DESC LIMIT 1`,
  ).get(userId, now.toUTC().toISO());
  return row ? { predictionId: row.id, madeAt: row.made_at, label: row.label, outcome: row.outcome } : null;
}
