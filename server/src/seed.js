import { DateTime } from 'luxon';
import { simulatePatient } from '@glucopal/ml';
import { createUser } from './auth/routes.js';
import { createPrescription } from './prescriptions/routes.js';
import { materializeDoses } from './schedule.js';

export const DEMO_PASSWORD = 'demo1234';
export const HISTORY_DAYS = 60;

export const DEMO_USERS = {
  riya: {
    email: 'riya@demo.app', name: 'Riya', diabetesType: 'type2', seed: 42,
    doctorName: 'Dr. Anita Mehta',
    items: [
      { name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] },
      { name: 'Glimepiride', form: 'tablet', strength: '1 mg', doseText: '1 tablet', times: ['08:00'] },
    ],
    // Misses evening doses and Friday/Saturday doses more often (true for Plan 2's insights).
    freshReading: 168,
    habits: { baseMissRate: 0.04, weekendMissBoost: 0.1, eveningMissBoost: 0.14, stressMissBoost: 0.08, lateRate: 0.12 },
  },
  arjun: {
    email: 'arjun@demo.app', name: 'Arjun', diabetesType: 'type1', seed: 7,
    doctorName: 'Dr. Rahul Sen',
    items: [
      { name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
      { name: 'Insulin aspart', form: 'insulin', insulinType: 'rapid', units: 6, times: ['08:00', '13:00', '20:00'] },
    ],
    freshReading: 96,
    habits: { baseMissRate: 0.05, weekendMissBoost: 0.05, eveningMissBoost: 0.03, stressMissBoost: 0.15, lateRate: 0.15 },
  },
};

/**
 * Replace the demo users with fresh ones: a prescription that began HISTORY_DAYS ago, simulated history
 * up to yesterday, and pending doses from today on. Other users are untouched.
 */
export function seed(db, { today = DateTime.now().toISODate(), timezone = 'UTC', now = DateTime.utc() } = {}) {
  const start = DateTime.fromISO(today, { zone: timezone }).minus({ days: HISTORY_DAYS });
  const todayStart = DateTime.fromISO(today, { zone: timezone }).startOf('day');
  const users = {};
  const del = db.prepare('DELETE FROM users WHERE email = ?');
  for (const [key, demo] of Object.entries(DEMO_USERS)) {
    del.run(demo.email);
    const user = createUser(db, { email: demo.email, password: DEMO_PASSWORD, name: demo.name, diabetesType: demo.diabetesType, timezone });
    users[key] = user;
    const { medicines } = createPrescription(db, user.id, {
      doctorName: demo.doctorName,
      issuedOn: start.toISODate(),
      startDate: start.toISODate(),
      endDate: todayStart.plus({ days: 90 }).toISODate(),
      items: demo.items,
    }, start.toUTC());

    const sim = simulatePatient({
      diabetesType: demo.diabetesType, days: HISTORY_DAYS, startDate: start.toISODate(), timezone,
      seed: demo.seed, medicines: demo.items, habits: demo.habits,
    });
    const medId = Object.fromEntries(medicines.map((m) => [m.name, m.id]));
    const upsertDose = db.prepare(
      `INSERT INTO doses (medicine_id, user_id, scheduled_at, status, responded_at, skip_reason, reminder_sent, followup_sent)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1)
       ON CONFLICT(medicine_id, scheduled_at) DO UPDATE SET status = excluded.status,
         responded_at = excluded.responded_at, skip_reason = excluded.skip_reason, reminder_sent = 1, followup_sent = 1`,
    );
    const addGlucose = db.prepare('INSERT INTO glucose_readings (user_id, measured_at, mg_dl, context) VALUES (?, ?, ?, ?)');
    const addCheckin = db.prepare('INSERT INTO checkins (user_id, date, answers_json) VALUES (?, ?, ?)');
    db.transaction(() => {
      for (const d of sim.doses) upsertDose.run(medId[d.medicineName], user.id, d.scheduledAt, d.status, d.respondedAt, d.skipReason);
      for (const g of sim.glucose) addGlucose.run(user.id, g.measuredAt, g.mgDl, g.context);
      for (const c of sim.checkins) addCheckin.run(user.id, c.date, JSON.stringify(c.answers));
    })();
    materializeDoses(db, user.id, todayStart.toUTC().toISO(), todayStart.plus({ days: 14 }).toUTC().toISO());
    if (key === 'riya') setDemoDay(db, user.id, todayStart, timezone);
    // A reading from 30 minutes ago, so the 6-hour glucose outlook has something recent to work from.
    const fresh = DateTime.fromISO(now.toISO()).minus({ minutes: 30 });
    if (fresh >= todayStart && fresh < todayStart.plus({ days: 1 })) {
      addGlucose.run(user.id, fresh.toUTC().toISO(), demo.freshReading, 'other');
    }
  }
  return { users };
}

/**
 * A realistic "demo day" for Riya: she skipped last night's evening Metformin because she was busy,
 * and this morning's check-in says she is stressed and slept badly. The models then flag tonight's dose.
 */
function setDemoDay(db, userId, todayStart, timezone) {
  const lastNight = todayStart.minus({ days: 1 }).set({ hour: 21 }).toUTC().toISO();
  db.prepare(
    `UPDATE doses SET status = 'skipped', skip_reason = 'busy', responded_at = ?
     WHERE user_id = ? AND scheduled_at = ? AND medicine_id IN (SELECT id FROM medicines WHERE user_id = ? AND name = 'Metformin')`,
  ).run(DateTime.fromISO(lastNight).plus({ minutes: 40 }).toUTC().toISO(), userId, lastNight, userId);
  const answers = {
    mood: 3, energy: 2, stress: 4, sleep_hours: 5.5, sleep_quality: 2, thirst: false, frequent_urination: false,
    shaky: false, dizzy: false, blurred_vision: false, fatigue: true, meals_count: 3, carbs_level: 'medium', exercise_minutes: 0, side_effects: 'none',
  };
  db.prepare(
    `INSERT INTO checkins (user_id, date, answers_json) VALUES (?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET answers_json = excluded.answers_json`,
  ).run(userId, todayStart.setZone(timezone).toISODate(), JSON.stringify(answers));
}
