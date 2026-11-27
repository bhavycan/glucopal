/** Load one user's History (the shape the ml package works on). */
export function loadHistory(db, userId) {
  const u = db.prepare('SELECT diabetes_type, timezone FROM users WHERE id = ?').get(userId);
  if (!u) return null;
  return {
    user: { diabetesType: u.diabetes_type, timezone: u.timezone },
    medicines: db.prepare('SELECT * FROM medicines WHERE user_id = ? ORDER BY id').all(userId).map((m) => ({
      id: m.id, name: m.name, form: m.form, insulinType: m.insulin_type, units: m.units, times: JSON.parse(m.times_json),
    })),
    doses: db.prepare('SELECT id, medicine_id, scheduled_at, status, responded_at, skip_reason FROM doses WHERE user_id = ? ORDER BY scheduled_at, id').all(userId)
      .map((d) => ({ id: d.id, medicineId: d.medicine_id, scheduledAt: d.scheduled_at, status: d.status, respondedAt: d.responded_at, skipReason: d.skip_reason })),
    checkins: db.prepare('SELECT date, answers_json FROM checkins WHERE user_id = ? ORDER BY date').all(userId)
      .map((c) => ({ date: c.date, answers: JSON.parse(c.answers_json) })),
    glucose: db.prepare('SELECT measured_at, mg_dl, context FROM glucose_readings WHERE user_id = ? ORDER BY measured_at').all(userId)
      .map((g) => ({ measuredAt: g.measured_at, mgDl: g.mg_dl, context: g.context })),
    micro: db.prepare('SELECT question_id, answer_json, asked_at FROM micro_answers WHERE user_id = ? ORDER BY asked_at').all(userId)
      .map((m) => ({ questionId: m.question_id, answer: JSON.parse(m.answer_json), askedAt: m.asked_at })),
  };
}
