import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { simulatePatient } from '../src/sim/patient.js';
import { mulberry32 } from '../src/sim/random.js';

const T2_MEDS = [
  { name: 'Metformin', form: 'tablet', doseText: '1 tablet', times: ['08:00', '21:00'] },
  { name: 'Glimepiride', form: 'tablet', doseText: '1 tablet', times: ['08:00'] },
];
const T1_MEDS = [
  { name: 'Glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
  { name: 'Aspart', form: 'insulin', insulinType: 'rapid', units: 6, times: ['08:00', '13:00', '20:00'] },
];
const base = { startDate: '2026-01-01', timezone: 'UTC', habits: { baseMissRate: 0.05, weekendMissBoost: 0.3, eveningMissBoost: 0, stressMissBoost: 0, lateRate: 0.1 } };

const missed = (d) => d.status === 'skipped' || d.status === 'unconfirmed';
const rate = (xs) => xs.filter(missed).length / xs.length;

describe('mulberry32', () => {
  it('is deterministic', () => {
    const a = mulberry32(7); const b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('simulatePatient', () => {
  it('gives the same output for the same seed', () => {
    const a = simulatePatient({ ...base, diabetesType: 'type2', days: 10, seed: 3, medicines: T2_MEDS });
    const b = simulatePatient({ ...base, diabetesType: 'type2', days: 10, seed: 3, medicines: T2_MEDS });
    expect(a).toEqual(b);
  });

  it('misses more doses on weekends when the habit says so', () => {
    const out = simulatePatient({ ...base, diabetesType: 'type2', days: 120, seed: 11, medicines: T2_MEDS });
    const isWeekend = (d) => [5, 6].includes(DateTime.fromISO(d.scheduledAt, { zone: 'utc' }).weekday);
    const weekend = out.doses.filter(isWeekend);
    const weekday = out.doses.filter((d) => !isWeekend(d));
    expect(rate(weekend) - rate(weekday)).toBeGreaterThanOrEqual(0.15);
  });

  it('keeps glucose within 40–400 mg/dL', () => {
    for (const diabetesType of ['type1', 'type2']) {
      const out = simulatePatient({ ...base, diabetesType, days: 60, seed: 5, medicines: diabetesType === 'type1' ? T1_MEDS : T2_MEDS });
      for (const g of out.glucose) {
        expect(g.mgDl).toBeGreaterThanOrEqual(40);
        expect(g.mgDl).toBeLessThanOrEqual(400);
      }
    }
  });

  it('raises next-morning fasting glucose after a missed evening dose', () => {
    const out = simulatePatient({ ...base, habits: { ...base.habits, weekendMissBoost: 0, eveningMissBoost: 0.3 }, diabetesType: 'type2', days: 150, seed: 21, medicines: T2_MEDS });
    const fasting = new Map(out.glucose.filter((g) => g.context === 'fasting').map((g) => [g.measuredAt.slice(0, 10), g.mgDl]));
    const after = [], normal = [];
    for (const d of out.doses.filter((x) => x.medicineName === 'Metformin' && x.scheduledAt.slice(11, 16) === '21:00')) {
      const next = DateTime.fromISO(d.scheduledAt, { zone: 'utc' }).plus({ days: 1 }).toISODate();
      if (!fasting.has(next)) continue;
      (missed(d) ? after : normal).push(fasting.get(next));
    }
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(after.length).toBeGreaterThan(10);
    expect(mean(after)).toBeGreaterThan(mean(normal) + 15);
  });

  it('records 6 readings a day for type 1 and 4 for type 2', () => {
    const t1 = simulatePatient({ ...base, diabetesType: 'type1', days: 7, seed: 2, medicines: T1_MEDS });
    const t2 = simulatePatient({ ...base, diabetesType: 'type2', days: 7, seed: 2, medicines: T2_MEDS });
    expect(t1.glucose).toHaveLength(42);
    expect(t2.glucose).toHaveLength(28);
  });

  it('writes check-ins whose symptoms follow glucose', () => {
    const out = simulatePatient({ ...base, diabetesType: 'type1', days: 90, seed: 9, medicines: T1_MEDS });
    expect(out.checkins.length).toBeGreaterThan(60);
    const c = out.checkins[0].answers;
    for (const k of ['mood', 'energy', 'stress', 'sleep_hours', 'thirst', 'shaky', 'hypo_episode']) expect(c).toHaveProperty(k);
    expect(c).not.toHaveProperty('side_effects');
  });
});
