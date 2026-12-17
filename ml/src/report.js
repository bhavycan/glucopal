/*
 * Clinical summary for a doctor visit, using the standard glucose metrics from the international
 * consensus on time in range (Battelino et al., Diabetes Care 2019):
 *   TIR  time in range 70–180 mg/dL (goal > 70 %)    TBR  below 70 (goal < 4 %), below 54 (goal < 1 %)
 *   TAR  above 180 (goal < 25 %)                      CV   coefficient of variation (goal ≤ 36 %)
 *   GMI  glucose management indicator, an estimated HbA1c: 3.31 + 0.02392 × mean mg/dL
 * AGP: ambulatory glucose profile, the 5th/25th/50th/75th/95th percentile of readings for each hour.
 * Anomalies: readings far from what is normal for that time of day, by robust z-score
 * (median and MAD instead of mean and SD, so the outliers cannot hide themselves).
 */
import { DateTime } from 'luxon';
import { MISSED, LABELLED } from './history.js';

const quantile = (sorted, q) => {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

export function glucoseMetrics(values) {
  const n = values.length;
  if (!n) return null;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / n);
  const share = (f) => values.filter(f).length / n;
  return {
    n,
    mean: r1(mean),
    sd: r1(sd),
    cv: r1((100 * sd) / mean),
    gmi: r1(3.31 + 0.02392 * mean),
    tir: share((v) => v >= 70 && v <= 180),
    tbr: share((v) => v < 70),
    tbrVeryLow: share((v) => v < 54),
    tar: share((v) => v > 180),
    tarVeryHigh: share((v) => v > 250),
  };
}

/** Percentile bands per hour of the day (local time). Hours with fewer than 3 readings are null. */
export function agpProfile(readings, tz) {
  const byHour = Array.from({ length: 24 }, () => []);
  for (const r of readings) byHour[DateTime.fromISO(r.measuredAt, { zone: 'utc' }).setZone(tz).hour].push(r.mgDl);
  return byHour.map((vals, hour) => {
    if (vals.length < 3) return { hour, n: vals.length, p5: null, p25: null, p50: null, p75: null, p95: null };
    const s = vals.slice().sort((a, b) => a - b);
    return { hour, n: s.length, p5: quantile(s, 0.05), p25: quantile(s, 0.25), p50: quantile(s, 0.5), p75: quantile(s, 0.75), p95: quantile(s, 0.95) };
  });
}

/** Readings whose robust z-score against others in the same reading context is beyond `threshold`. */
export function detectAnomalies(readings, { threshold = 3.0, minGroup = 6 } = {}) {
  const groups = new Map();
  for (const r of readings) {
    if (!groups.has(r.context)) groups.set(r.context, []);
    groups.get(r.context).push(r);
  }
  const out = [];
  for (const [context, rs] of groups) {
    if (rs.length < minGroup) continue;
    const s = rs.map((r) => r.mgDl).sort((a, b) => a - b);
    const median = quantile(s, 0.5);
    const mad = quantile(s.map((v) => Math.abs(v - median)).sort((a, b) => a - b), 0.5) || 1;
    for (const r of rs) {
      const z = (0.6745 * (r.mgDl - median)) / mad;
      const clinical = r.mgDl < 54 || r.mgDl > 300;
      if (Math.abs(z) >= threshold || clinical) {
        out.push({ ...r, z: r1(z), typical: Math.round(median), direction: r.mgDl < median ? 'low' : 'high', clinical });
      }
    }
  }
  return out.sort((a, b) => (a.measuredAt < b.measuredAt ? 1 : -1));
}

/** Taken vs missed per medicine and per time of day. */
export function adherenceSummary(history, fromISO, toISO) {
  const tz = history.user.timezone;
  const doses = history.doses.filter((d) => LABELLED.has(d.status) && d.scheduledAt >= fromISO && d.scheduledAt < toISO);
  const meds = new Map(history.medicines.map((m) => [m.id, m]));
  const byMed = new Map();
  const bySlot = { morning: [0, 0], afternoon: [0, 0], evening: [0, 0] };
  const reasons = {};
  for (const d of doses) {
    const name = meds.get(d.medicineId)?.name || 'Medicine';
    if (!byMed.has(name)) byMed.set(name, { name, taken: 0, late: 0, missed: 0 });
    const m = byMed.get(name);
    const h = DateTime.fromISO(d.scheduledAt, { zone: 'utc' }).setZone(tz).hour;
    const slot = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
    bySlot[slot][1] += 1;
    if (MISSED.has(d.status)) {
      m.missed += 1;
      if (d.skipReason) reasons[d.skipReason] = (reasons[d.skipReason] || 0) + 1;
    } else {
      m.taken += 1;
      bySlot[slot][0] += 1;
      if (d.status === 'taken_late') m.late += 1;
    }
  }
  const total = doses.length;
  const taken = doses.filter((d) => !MISSED.has(d.status)).length;
  return {
    total,
    taken,
    rate: total ? taken / total : null,
    medicines: [...byMed.values()].map((m) => ({ ...m, rate: (m.taken) / Math.max(1, m.taken + m.missed) })),
    bySlot: Object.fromEntries(Object.entries(bySlot).map(([k, [t, n]]) => [k, n ? t / n : null])),
    reasons,
  };
}

const pct = (v) => `${Math.round(v * 100)}%`;

/** A short plain-language summary of the period (template-based natural-language generation). */
export function narrative({ metrics, previous, adherence, anomalies, days }) {
  if (!metrics) return ['Not enough glucose readings in this period to summarise.'];
  const lines = [];
  const goal = metrics.tir >= 0.7 ? 'meeting' : 'below';
  lines.push(`Over the last ${days} days, ${pct(metrics.tir)} of readings were in range (70–180 mg/dL), ${goal} the 70% goal.`);
  if (previous) {
    const d = Math.round((metrics.tir - previous.tir) * 100);
    if (Math.abs(d) >= 3) lines.push(`Time in range ${d > 0 ? 'improved' : 'fell'} by ${Math.abs(d)} points compared with the ${days} days before.`);
  }
  lines.push(`Average glucose ${Math.round(metrics.mean)} mg/dL, which corresponds to an estimated HbA1c (GMI) of ${metrics.gmi}%.`);
  if (metrics.tbr >= 0.04) lines.push(`Lows are above target: ${pct(metrics.tbr)} of readings under 70 mg/dL (goal under 4%).`);
  if (metrics.cv > 36) lines.push(`Glucose is quite variable (CV ${metrics.cv}%, goal 36% or less).`);
  if (adherence?.rate != null) {
    const slots = Object.entries(adherence.bySlot).filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]);
    const weakest = slots[0];
    lines.push(`${pct(adherence.rate)} of doses were taken${weakest && weakest[1] < adherence.rate - 0.05 ? `; ${weakest[0]} doses were missed most (${pct(1 - weakest[1])} missed)` : ''}.`);
  }
  if (anomalies?.length) lines.push(`${anomalies.length} unusual reading${anomalies.length === 1 ? ' was' : 's were'} flagged for review.`);
  return lines;
}
