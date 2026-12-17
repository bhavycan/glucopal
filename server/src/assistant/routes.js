import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { understand, INTENT_LABELS } from '@glucopal/ml';
import { parse } from '../validate.js';
import { requireAuth } from '../auth/middleware.js';
import { respondToDose } from '../doses/respond.js';
import { DOSE_SELECT, toDose } from '../doses/routes.js';
import { predictForUser } from '../ai/service.js';
import { explainForUser } from '../ai/twin.js';
import { loadHistory } from '../ai/history.js';
import { adherenceSummary } from '@glucopal/ml';

const schema = z.object({ text: z.string().trim().min(1, 'Say or type something').max(300, 'Keep it under 300 characters') });
const pct = (v) => `${Math.round(v * 100)}%`;
const OUTLOOK = { low: 'a risk of going low', high: 'a risk of going high', normal: 'steady, in range' };

function timeIn(tz, iso) {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz).toFormat('h:mm a');
}

/** The open dose to answer: the named medicine if any, otherwise the one closest to now. */
function pickDose(db, user, entities, now) {
  const from = now.minus({ hours: 14 }).toUTC().toISO();
  const to = now.plus({ hours: 6 }).toUTC().toISO();
  let rows = db.prepare(`${DOSE_SELECT} WHERE d.user_id = ? AND d.scheduled_at >= ? AND d.scheduled_at <= ?
    AND d.status IN ('pending','snoozed','unconfirmed') ORDER BY d.scheduled_at`).all(user.id, from, to);
  if (entities.medicine) rows = rows.filter((r) => r.medicine_id === entities.medicine.id || r.m_name === entities.medicine.name);
  if (entities.slot) {
    const local = (r) => DateTime.fromISO(r.scheduled_at, { zone: 'utc' }).setZone(user.timezone).hour;
    const want = rows.filter((r) => (entities.slot === 'evening' ? local(r) >= 17 : local(r) < 12));
    if (want.length) rows = want;
  }
  if (!rows.length) return null;
  const t = now.toMillis();
  return rows.slice().sort((a, b) => Math.abs(Date.parse(a.scheduled_at) - t) - Math.abs(Date.parse(b.scheduled_at) - t))[0];
}

export async function handleMessage({ db, registry, user, text, now = DateTime.utc() }) {
  const medicines = db.prepare('SELECT id, name, form, insulin_type FROM medicines WHERE user_id = ?').all(user.id)
    .map((m) => ({ id: m.id, name: m.name, form: m.form, insulinType: m.insulin_type }));
  const u = understand(text, { medicines });
  const { intent, entities } = u;
  const top = Object.entries(u.probs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, p]) => ({ intent: k, label: INTENT_LABELS[k], prob: Math.round(p * 1000) / 1000 }));
  const base = { intent, label: INTENT_LABELS[intent], confidence: Math.round(u.confidence * 1000) / 1000, entities, top };
  const say = (reply, extra = {}) => ({ ...base, reply, ...extra });
  const tz = user.timezone;

  switch (intent) {
    case 'log_glucose': {
      if (!entities.glucose) return say('What was the number on your meter? For example: "my sugar is 132 after lunch".');
      const { mgDl } = entities.glucose;
      if (mgDl < 20 || mgDl > 600) return say('That reading looks wrong. Check the number and the unit.');
      const context = entities.context || 'other';
      db.prepare('INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, ?, ?)').run(user.id, now.toUTC().toISO(), mgDl, context);
      let reply = `Saved ${mgDl} mg/dL${context !== 'other' ? ` (${context.replace('_', ' ')})` : ''}.`;
      if (mgDl < 70) reply += ' That is low. Have 15 g of fast sugar, like juice or glucose tablets, and check again in 15 minutes.';
      else if (mgDl > 250) reply += ' That is high. Drink water, and follow your plan for high readings.';
      else if (mgDl <= 180) reply += ' Nicely in range.';
      return say(reply, { done: true, refresh: true });
    }
    case 'took_dose':
    case 'skip_dose': {
      const row = pickDose(db, user, entities, now);
      if (!row) return say(entities.medicine ? `I couldn't find an open ${entities.medicine.name} dose around now.` : 'There is no open dose around now.');
      const action = intent === 'took_dose' ? 'taken' : 'skipped';
      const reason = /forg/.test(text.toLowerCase()) ? 'forgot' : /ran out/.test(text.toLowerCase()) ? 'ran_out' : /busy/.test(text.toLowerCase()) ? 'busy' : 'other';
      const dose = respondToDose(db, { doseId: row.id, userId: user.id, action, reason: action === 'skipped' ? reason : undefined, now });
      const when = timeIn(tz, row.scheduled_at);
      return say(action === 'taken'
        ? `Marked your ${when} ${row.m_name} as taken${dose.status === 'taken_late' ? ' (late)' : ''}. Well done!`
        : `Marked your ${when} ${row.m_name} as skipped. I'll keep an eye on your glucose outlook.`, { done: true, refresh: true, dose });
    }
    case 'outlook': {
      const p = await predictForUser(db, registry, user.id, now.toUTC().toISO());
      if (!p.glucose) return say('Log a glucose reading first, then I can forecast the next 6 hours.', { action: { type: 'navigate', to: '/checkin' } });
      const g = p.glucose;
      const probs = g.probs ? ` (low ${pct(g.probs.low)}, in range ${pct(g.probs.normal)}, high ${pct(g.probs.high)})` : '';
      return say(`For the next ${g.horizonHours} hours it looks ${OUTLOOK[g.label] || g.label}${probs}. ${g.reasons[0] || ''}`.trim());
    }
    case 'explain': {
      const ex = await explainForUser(db, registry, user.id, now);
      if (!ex.glucose) return say('I need a reading from the last 6 hours to explain the glucose outlook.');
      const pos = ex.glucose.contributions.filter((c) => c.value > 0.005).slice(0, 2).map((c) => c.label.toLowerCase());
      const neg = ex.glucose.contributions.filter((c) => c.value < -0.005).slice(0, 1).map((c) => c.label.toLowerCase());
      return say(`The model says "${ex.glucose.label === 'normal' ? 'in range' : ex.glucose.label}" mostly because of ${pos.join(' and ') || 'your recent pattern'}${neg.length ? `, while ${neg[0]} pulls the other way` : ''}.`, { action: { type: 'navigate', to: '/today?why=1' } });
    }
    case 'adherence': {
      const h = loadHistory(db, user.id);
      const week = adherenceSummary(h, now.minus({ days: 7 }).toUTC().toISO(), now.toUTC().toISO());
      if (!week.total) return say('No doses recorded this week yet.');
      const missed = week.total - week.taken;
      return say(`This week you took ${week.taken} of ${week.total} doses (${pct(week.rate)}).${missed ? ` ${missed} missed.` : ' Perfect week!'}`);
    }
    case 'next_dose': {
      const row = db.prepare(`${DOSE_SELECT} WHERE d.user_id = ? AND d.scheduled_at >= ? AND d.status IN ('pending','snoozed') ORDER BY d.scheduled_at LIMIT 1`)
        .get(user.id, now.minus({ minutes: 60 }).toUTC().toISO());
      if (!row) return say('No upcoming doses in your schedule.');
      const d = toDose(row);
      return say(`Next: ${d.medicine.name}${d.medicine.doseText ? `, ${d.medicine.doseText}` : d.medicine.units ? `, ${d.medicine.units} units` : ''} at ${timeIn(tz, d.scheduledAt)}.`);
    }
    case 'what_if': {
      const q = new URLSearchParams();
      if (entities.food) q.set('carbs', String(entities.food.carbs));
      if (entities.exercise) q.set('walk', String(entities.exercise.minutes));
      if (/skip/.test(text.toLowerCase()) && entities.medicine) q.set('skip', '1');
      const what = entities.food ? `${entities.food.items.join(' + ')} (~${entities.food.carbs} g carbs)` : entities.exercise ? `a ${entities.exercise.minutes}-minute walk` : 'your scenario';
      return say(`Let's simulate ${what} on your digital twin.`, { action: { type: 'navigate', to: `/twin?${q}` } });
    }
    case 'report':
      return say('Here is your doctor report: time in range, estimated HbA1c and your adherence.', { action: { type: 'navigate', to: '/report' } });
    case 'symptom': {
      const s = entities.symptom || 'unwell';
      const lowish = ['shaky', 'sweaty', 'confused', 'light headed', 'dizzy', 'weak', 'hungry'].includes(s);
      if (/shaky|dizzy/.test(s)) {
        db.prepare('INSERT INTO micro_answers (user_id, question_id, answer_json, asked_at) VALUES (?, ?, ?, ?)')
          .run(user.id, 'symptom_now', JSON.stringify('shaky'), now.toUTC().toISO());
      } else if (/thirst/.test(s)) {
        db.prepare('INSERT INTO micro_answers (user_id, question_id, answer_json, asked_at) VALUES (?, ?, ?, ?)')
          .run(user.id, 'symptom_now', JSON.stringify('thirsty'), now.toUTC().toISO());
      }
      return say(lowish
        ? `Feeling ${s} can be a sign of a low. Check your glucose now. If it is under 70, have 15 g of fast sugar and re-check in 15 minutes. If you feel very unwell, get help.`
        : `Noted that you feel ${s}. Check your glucose and log it so I can update your outlook.`, { done: true, refresh: true, urgent: lowish });
    }
    default:
      return say('I can log a reading ("sugar 140 after lunch"), mark doses ("I took metformin"), forecast ("will I go low?"), explain ("why?"), simulate ("what if I eat pizza?") or open your doctor report.');
  }
}

export function assistantRoutes() {
  const r = Router();
  r.use('/assistant', requireAuth);
  r.post('/assistant', async (req, res, next) => {
    try {
      const { text } = parse(schema, req.body);
      res.json(await handleMessage({ db: req.app.locals.db, registry: req.app.locals.registry, user: req.user, text }));
    } catch (e) {
      next(e);
    }
  });
  return r;
}
