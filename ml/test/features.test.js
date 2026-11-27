import { describe, it, expect } from 'vitest';
import { MISSED_FEATURES, missedDoseRows, missedDoseFeatures } from '../src/features/missed.js';
import { GLUCOSE_FEATURES, SEQ_LEN, glucoseRows, glucoseFeatures } from '../src/features/glucose.js';
import { chronoSplit } from '../src/split.js';
import { fitNormalizer, applyNormalizer } from '../src/normalize.js';
import { simToHistory } from '../src/history.js';
import { simulatePatient } from '../src/sim/patient.js';

const f = (row, name) => row[MISSED_FEATURES.indexOf(name)];
const g = (row, name) => row[GLUCOSE_FEATURES.indexOf(name)];

// 2026-01-09 is a Friday. UTC timezone keeps local = UTC.
const base = () => ({
  user: { diabetesType: 'type2', timezone: 'UTC' },
  medicines: [{ id: 1, name: 'Metformin', form: 'tablet', times: ['08:00', '21:00'] }, { id: 2, name: 'Glimepiride', form: 'tablet', times: ['08:00'] }],
  doses: [
    { id: 1, medicineId: 1, scheduledAt: '2026-01-07T21:00:00.000Z', status: 'skipped' },
    { id: 2, medicineId: 1, scheduledAt: '2026-01-08T08:00:00.000Z', status: 'taken', respondedAt: '2026-01-08T08:05:00.000Z' },
    { id: 3, medicineId: 1, scheduledAt: '2026-01-08T21:00:00.000Z', status: 'unconfirmed' },
    { id: 4, medicineId: 1, scheduledAt: '2026-01-09T08:00:00.000Z', status: 'taken', respondedAt: '2026-01-09T08:10:00.000Z' },
    { id: 5, medicineId: 1, scheduledAt: '2026-01-09T21:00:00.000Z', status: 'taken', respondedAt: '2026-01-09T21:02:00.000Z' },
    { id: 6, medicineId: 1, scheduledAt: '2026-01-10T08:00:00.000Z', status: 'pending' },
  ],
  checkins: [
    { date: '2026-01-08', answers: { stress: 1, sleep_hours: 8, mood: 4 } },
    { date: '2026-01-09', answers: { stress: 5, sleep_hours: 5, mood: 2 } },
  ],
  glucose: [],
  micro: [{ questionId: 'busy_day', answer: true, askedAt: '2026-01-09T10:00:00.000Z' }],
});

describe('missed-dose features', () => {
  it('describes the dose time and only counts earlier misses', () => {
    const { X, y, meta } = missedDoseRows(base());
    expect(meta.map((m) => m.doseId)).toEqual([1, 2, 3, 4, 5]); // pending dose 6 is not a label
    expect(y).toEqual([1, 0, 1, 0, 0]);
    const fri21 = X[4];
    expect(f(fri21, 'is_weekend')).toBe(1);
    expect(f(fri21, 'is_evening')).toBe(1);
    expect(f(fri21, 'misses_7d')).toBe(2);
    expect(f(X[0], 'misses_7d')).toBe(0);
    expect(f(fri21, 'prev_dose_missed')).toBe(0);
    expect(f(X[3], 'prev_dose_missed')).toBe(1);
    expect(f(fri21, 'slot_miss_rate_14d')).toBe(1); // both earlier 21:00 doses missed
  });

  it('uses same-day check-ins and micro answers only for afternoon/evening doses (no leakage)', () => {
    const { X } = missedDoseRows(base());
    const fri08 = X[3];
    const fri21 = X[4];
    expect(f(fri08, 'stress')).toBe(1); // previous day's check-in
    expect(f(fri21, 'stress')).toBe(5); // same day, dose after noon
    expect(f(fri08, 'busy_day')).toBe(0); // asked at 10:00, after the 08:00 dose
    expect(f(fri21, 'busy_day')).toBe(1);
  });

  it('builds features for a pending dose with the same layout', () => {
    const h = base();
    const row = missedDoseFeatures(h, h.doses[5]);
    expect(row).toHaveLength(MISSED_FEATURES.length);
    expect(f(row, 'is_weekend')).toBe(1); // Saturday
    expect(f(row, 'streak_taken')).toBe(2);
  });
});

describe('glucose features', () => {
  const h = () => ({
    ...base(),
    glucose: [
      { measuredAt: '2026-01-09T07:00:00.000Z', mgDl: 120, context: 'fasting' },
      { measuredAt: '2026-01-09T10:00:00.000Z', mgDl: 150, context: 'after_meal' },
      { measuredAt: '2026-01-09T13:00:00.000Z', mgDl: 140, context: 'before_meal' },
      { measuredAt: '2026-01-09T16:00:00.000Z', mgDl: 60, context: 'after_meal' },
      { measuredAt: '2026-01-09T20:00:00.000Z', mgDl: 250, context: 'before_meal' },
      { measuredAt: '2026-01-10T07:00:00.000Z', mgDl: 130, context: 'fasting' },
    ],
    doses: [
      ...base().doses.slice(0, 5),
      { id: 9, medicineId: 2, scheduledAt: '2026-01-09T10:00:00.000Z', status: 'skipped' },
    ],
  });

  it('labels the next reading low / normal / high and never uses it as input', () => {
    const { X, seq, y, meta } = glucoseRows(h());
    // samples predict readings 3 (60), 4 (250); reading 5 is >6 h after reading 4
    expect(meta.map((m) => m.target)).toEqual(['2026-01-09T16:00:00.000Z', '2026-01-09T20:00:00.000Z']);
    expect(y).toEqual([0, 2]);
    expect(g(X[0], 'last_mgdl')).toBe(140);
    expect(g(X[1], 'last_mgdl')).toBe(60);
    expect(seq[0]).toHaveLength(SEQ_LEN);
    expect(seq[0][SEQ_LEN - 1][0]).toBeCloseTo(140 / 400);
  });

  it('flags a dose missed in the 6 hours before the prediction time', () => {
    const { X } = glucoseRows(h());
    expect(g(X[0], 'missed_dose_6h')).toBe(1); // dose skipped at 10:00, predicting from 13:00
    expect(g(X[1], 'missed_dose_6h')).toBe(1); // 10:00 still within 6 h of 16:00
  });

  it('computes live features at any time', () => {
    const { x, seq } = glucoseFeatures(h(), '2026-01-09T21:00:00.000Z');
    expect(g(x, 'last_mgdl')).toBe(250);
    expect(seq).toHaveLength(SEQ_LEN);
  });
});

describe('split and normaliser', () => {
  it('splits in time order 70/15/15', () => {
    const s = chronoSplit(100);
    expect([s.train.length, s.val.length, s.test.length]).toEqual([70, 15, 15]);
    expect(Math.max(...s.train)).toBeLessThan(Math.min(...s.val));
    expect(Math.max(...s.val)).toBeLessThan(Math.min(...s.test));
  });

  it('z-scores with std 0 treated as 1', () => {
    const n = fitNormalizer([[1, 5], [3, 5]]);
    expect(n).toEqual({ mean: [2, 5], std: [1, 1] });
    expect(applyNormalizer(n, [[3, 5]])).toEqual([[1, 0]]);
  });
});

describe('simToHistory', () => {
  it('turns simulator output into a History with ids', () => {
    const medicines = [{ name: 'Metformin', form: 'tablet', times: ['08:00'] }];
    const sim = simulatePatient({ diabetesType: 'type2', days: 5, startDate: '2026-01-01', timezone: 'UTC', seed: 1, medicines });
    const hist = simToHistory(sim, { medicines, diabetesType: 'type2', timezone: 'UTC' });
    expect(hist.medicines[0].id).toBe(1);
    expect(hist.doses.every((d) => d.medicineId === 1 && d.id > 0)).toBe(true);
    expect(missedDoseRows(hist).X).toHaveLength(5);
  });
});
