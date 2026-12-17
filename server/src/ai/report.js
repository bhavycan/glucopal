import { DateTime } from 'luxon';
import { glucoseMetrics, agpProfile, detectAnomalies, adherenceSummary, narrative } from '@glucopal/ml';
import { loadHistory } from './history.js';

export const REPORT_DAYS = [7, 14, 30, 90];

/** Everything the doctor report shows for the last `days` days. */
export function buildReport(db, registry, user, days = 30, now = DateTime.utc()) {
  const history = loadHistory(db, user.id);
  const tz = history.user.timezone;
  const to = now.toUTC().toISO();
  const from = now.minus({ days }).toUTC().toISO();
  const prevFrom = now.minus({ days: 2 * days }).toUTC().toISO();
  const readings = history.glucose.filter((g) => g.measuredAt >= from && g.measuredAt < to);
  const prevReadings = history.glucose.filter((g) => g.measuredAt >= prevFrom && g.measuredAt < from);
  const metrics = glucoseMetrics(readings.map((r) => r.mgDl));
  const previous = glucoseMetrics(prevReadings.map((r) => r.mgDl));
  const adherence = adherenceSummary(history, from, to);
  const anomalies = detectAnomalies(readings).slice(0, 8).map((a) => ({
    measuredAt: a.measuredAt, mgDl: a.mgDl, context: a.context, typical: a.typical, z: a.z, direction: a.direction, clinical: a.clinical,
  }));

  // Daily average glucose and dose adherence, for the trend chart.
  const days_ = new Map();
  const dayOf = (iso) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz).toISODate();
  for (const r of readings) {
    const d = dayOf(r.measuredAt);
    if (!days_.has(d)) days_.set(d, { date: d, sum: 0, n: 0, taken: 0, doses: 0 });
    const x = days_.get(d);
    x.sum += r.mgDl;
    x.n += 1;
  }
  for (const dose of history.doses) {
    if (dose.scheduledAt < from || dose.scheduledAt >= to || dose.status === 'pending' || dose.status === 'snoozed') continue;
    const d = dayOf(dose.scheduledAt);
    if (!days_.has(d)) days_.set(d, { date: d, sum: 0, n: 0, taken: 0, doses: 0 });
    const x = days_.get(d);
    x.doses += 1;
    if (dose.status === 'taken' || dose.status === 'taken_late') x.taken += 1;
  }
  const daily = [...days_.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => ({
    date: x.date, mean: x.n ? Math.round(x.sum / x.n) : null, adherence: x.doses ? Math.round((100 * x.taken) / x.doses) : null,
  }));

  const personal = registry.userReport?.(user.id);
  const general = registry.report?.();
  return {
    patient: { name: user.name, diabetesType: user.diabetesType, timezone: tz },
    period: { days, from, to },
    generatedAt: to,
    medicines: history.medicines.map((m) => ({ name: m.name, form: m.form, times: m.times, units: m.units, insulinType: m.insulinType })),
    metrics,
    previous,
    agp: agpProfile(readings, tz),
    anomalies,
    adherence,
    daily,
    summary: narrative({ metrics, previous, adherence, anomalies, days }),
    ai: {
      missedModel: personal?.missed?.chosen === 'personal' ? 'personal' : 'general',
      glucoseModel: personal?.glucose?.chosen === 'personal' ? 'personal' : 'general',
      generalAuc: general?.missed?.candidates?.[general.missed.chosen]?.auc ?? null,
      generalMacroF1: general?.glucose?.candidates?.[general.glucose.chosen]?.macroF1 ?? null,
      feedback: personal?.feedback ?? null,
    },
  };
}
