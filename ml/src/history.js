import { DateTime } from 'luxon';

/*
 * History: the one data shape every model uses.
 * { user: { diabetesType, timezone }, medicines: [{ id, name, form, insulinType, units, times }],
 *   doses: [{ id, medicineId, scheduledAt, status, respondedAt }], checkins: [{ date, answers }],
 *   glucose: [{ measuredAt, mgDl, context }], micro: [{ questionId, answer, askedAt }] }
 * Times are UTC ISO strings, every list sorted by time.
 */

export const MISSED = new Set(['skipped', 'unconfirmed']);
export const LABELLED = new Set(['taken', 'taken_late', 'skipped', 'unconfirmed']);
export const SULFONYLUREA = /glimepiride|glipizide|gliclazide|glibenclamide/i;

export const ms = (iso) => Date.parse(iso);
export const local = (iso, tz) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz);

export function simToHistory(sim, { medicines, diabetesType, timezone }) {
  const meds = medicines.map((m, i) => ({ id: i + 1, insulinType: null, units: null, ...m }));
  const idByName = Object.fromEntries(meds.map((m) => [m.name, m.id]));
  return {
    user: { diabetesType, timezone },
    medicines: meds,
    doses: sim.doses.map((d, i) => ({ id: i + 1, medicineId: idByName[d.medicineName], scheduledAt: d.scheduledAt, status: d.status, respondedAt: d.respondedAt })),
    checkins: sim.checkins.map((c) => ({ ...c })),
    glucose: sim.glucose.map((g) => ({ ...g })),
    micro: [],
  };
}

/**
 * Check-in answers usable at `atISO`: the latest check-in dated before that local day,
 * or the same day when it is already afternoon (people check in during the day).
 */
export function checkinAt(history, atISO) {
  const l = local(atISO, history.user.timezone);
  const today = l.toISODate();
  let best = null;
  for (const c of history.checkins) {
    if (c.date < today || (c.date === today && l.hour >= 12)) best = c;
    else if (c.date > today) break;
  }
  return best?.answers || {};
}

/** Micro answers given earlier on the same local day, before `atISO`: { questionId: answer }. */
export function microAt(history, atISO) {
  const tz = history.user.timezone;
  const day = local(atISO, tz).toISODate();
  const t = ms(atISO);
  const out = {};
  for (const m of history.micro || []) {
    if (ms(m.askedAt) <= t && local(m.askedAt, tz).toISODate() === day) out[m.questionId] = m.answer;
  }
  return out;
}
