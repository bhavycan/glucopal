import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { HttpError } from '../errors.js';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';
import { dailyQuestions, pickMicroQuestion, findQuestion, checkAnswer, MICRO_POOL } from '../questions/bank.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const checkinSchema = z.object({ date: isoDate, answers: z.record(z.string(), z.unknown()) });
const rangeSchema = z.object({ from: isoDate.optional(), to: isoDate.optional() });

export function checkinRoutes() {
  const r = Router();
  r.use(['/checkins', '/questions'], requireAuth);

  r.get('/questions/daily', (req, res) => res.json(dailyQuestions(req.user.diabetesType)));

  r.get('/questions/micro', (req, res) => {
    const db = req.app.locals.db;
    const q = pickMicroQuestion(db, req.user.id, DateTime.utc(), Math.random, { predictions: storedPredictions(db, req.user.id) });
    if (!q) return res.status(204).end();
    res.json(q);
  });

  r.post('/questions/micro/:questionId', (req, res) => {
    const q = MICRO_POOL.find((x) => x.id === req.params.questionId);
    if (!q) throw new HttpError(404, 'Unknown question');
    const err = checkAnswer(q, req.body?.answer);
    if (err) throw new HttpError(400, err, { answer: err });
    req.app.locals.db
      .prepare('INSERT INTO micro_answers (user_id, question_id, answer_json, asked_at) VALUES (?, ?, ?, ?)')
      .run(req.user.id, q.id, JSON.stringify(req.body.answer), DateTime.utc().toISO());
    res.status(201).json({ ok: true });
  });

  r.post('/checkins', (req, res) => {
    const { date, answers } = parse(checkinSchema, req.body);
    const daily = dailyQuestions(req.user.diabetesType);
    const fields = {};
    for (const [id, value] of Object.entries(answers)) {
      const q = daily.find((x) => x.id === id);
      const err = q ? checkAnswer(q, value) : 'Unknown question';
      if (err) fields[`answers.${id}`] = err;
    }
    if (Object.keys(fields).length) throw new HttpError(400, 'Please check the highlighted answers', fields);
    req.app.locals.db
      .prepare(
        `INSERT INTO checkins (user_id, date, answers_json) VALUES (?, ?, ?)
         ON CONFLICT(user_id, date) DO UPDATE SET answers_json = excluded.answers_json`,
      )
      .run(req.user.id, date, JSON.stringify(answers));
    res.json({ date, answers });
  });

  r.get('/checkins', (req, res) => {
    const { from = '0000-01-01', to = '9999-12-31' } = parse(rangeSchema, req.query);
    const rows = req.app.locals.db
      .prepare('SELECT date, answers_json FROM checkins WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date')
      .all(req.user.id, from, to);
    res.json(rows.map((row) => ({ date: row.date, answers: JSON.parse(row.answers_json) })));
  });
  return r;
}

export { findQuestion };

/** Today's dose predictions and the latest glucose prediction (last 3 h), for the question picker. */
function storedPredictions(db, userId) {
  const now = DateTime.utc();
  const rows = db
    .prepare('SELECT kind, prob_json, made_at FROM predictions WHERE user_id = ? AND made_at >= ? AND horizon_end >= ? ORDER BY made_at DESC')
    .all(userId, now.minus({ hours: 24 }).toISO(), now.toISO());
  const doses = [];
  let glucose = null;
  for (const r of rows) {
    const p = JSON.parse(r.prob_json);
    if (r.kind === 'dose' && typeof p.miss === 'number') doses.push({ prob: p.miss });
    if (r.kind === 'glucose' && !glucose && r.made_at >= now.minus({ hours: 3 }).toISO()) glucose = { probs: p };
  }
  return { doses, glucose };
}
