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
import { getTfBackendName, labelledDays, habitProfiles, PERSONAL_MIN_DAYS, evaluateIntentModel } from '@glucopal/ml';
import { runTwin, explainForUser } from './twin.js';
import { buildReport, REPORT_DAYS } from './report.js';

let nlpReport = null;
/** The intent classifier's held-out evaluation, computed once (it takes a few milliseconds). */
export function nlpLabReport() {
  if (!nlpReport) nlpReport = evaluateIntentModel();
  return nlpReport;
}

const num = (max) => z.coerce.number().min(0).max(max).optional();
const twinSchema = z.object({
  carbs: num(250), mealInMin: num(360), exerciseMinutes: num(120), exerciseInMin: num(360),
  rapidUnits: num(30), rapidInMin: num(360), skipNextDose: z.boolean().optional(),
}).default({});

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
      nlp: nlpLabReport(),
    });
  });

  // Explainable AI: why the models said what they said today.
  r.get('/ai/explain', async (req, res, next) => {
    try {
      res.json(await explainForUser(req.app.locals.db, req.app.locals.registry, req.user.id));
    } catch (e) {
      next(e);
    }
  });

  // Digital twin: simulate the next hours under a scenario, with the model's view and suggestions.
  r.post('/ai/twin', async (req, res, next) => {
    try {
      const scenario = parse(twinSchema, req.body ?? {});
      res.json(await runTwin(req.app.locals.db, req.app.locals.registry, req.user.id, scenario));
    } catch (e) {
      next(e);
    }
  });

  r.get('/ai/report', (req, res) => {
    const { days } = parse(z.object({ days: z.coerce.number().refine((d) => REPORT_DAYS.includes(d), 'Choose 7, 14, 30 or 90 days').default(30) }), req.query);
    res.json(buildReport(req.app.locals.db, req.app.locals.registry, req.user, days));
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
