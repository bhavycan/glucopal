import { describe, it, expect, beforeAll } from 'vitest';
import { getTf } from '../src/tf.js';
import { missedDoseRows } from '../src/features/missed.js';
import { glucoseRows } from '../src/features/glucose.js';
import { combineRows } from '../src/split.js';
import { trainMissed } from '../src/models/missed.js';
import { trainGlucose } from '../src/models/glucose.js';
import { personalize, labelledDays, chooseModel, PERSONAL_MIN_DAYS } from '../src/personalize.js';
import { patient } from './helpers.js';

let tf;
let general;
beforeAll(async () => {
  tf = await getTf();
  const cohort = [1, 2, 3, 4, 5, 6].map((seed) => patient({ seed, days: 120, habits: { baseMissRate: 0.04, eveningMissBoost: 0.3, weekendMissBoost: 0.1 } }));
  const m = await trainMissed(tf, combineRows(cohort.map(missedDoseRows)), { kind: 'logistic' });
  const g = await trainGlucose(tf, combineRows(cohort.map(glucoseRows)), { kind: 'dense' });
  general = { missed: { model: m.model, norm: m.norm, kind: 'logistic' }, glucose: { model: g.model, norm: g.norm, kind: 'dense' } };
}, 120_000);

describe('personalize', () => {
  it('learns a user whose pattern is the opposite of the general population', async () => {
    // this user misses mornings, while the general model learned that evenings are risky
    const history = patient({ seed: 42, days: 90, habits: { baseMissRate: 0.4, eveningMissBoost: -0.35, weekendMissBoost: 0 } });
    const r = await personalize(tf, { general, history });
    expect(r.coldStart).toBe(false);
    expect(r.daysOfData).toBe(90);
    expect(r.missed.metrics.personal.auc).toBeGreaterThan(r.missed.metrics.general.auc);
    expect(r.missed.chosen).toBe('personal');
    expect(r.glucose.chosen).toMatch(/general|personal/);
  }, 120_000);

  it('waits for 14 days of data before personalising', async () => {
    const history = patient({ seed: 7, days: 5 });
    expect(labelledDays(history)).toBe(5);
    const r = await personalize(tf, { general, history });
    expect(PERSONAL_MIN_DAYS).toBe(14);
    expect(r).toMatchObject({ coldStart: true, daysOfData: 5 });
    expect(r.missed).toBeUndefined();
  });

  it('keeps the general model when the personal one scores worse', () => {
    expect(chooseModel(0.7, 0.65)).toBe('general');
    expect(chooseModel(0.7, 0.72)).toBe('personal');
  });

  it('keeps the general model on a tie or when the test slice cannot tell them apart', () => {
    expect(chooseModel(0.7, 0.7)).toBe('general');
    expect(chooseModel(0.5, 0.9, { comparable: false })).toBe('general');
  });

  it('does not claim a personal win for a user who never misses', async () => {
    const history = patient({ seed: 9, days: 20, habits: { baseMissRate: 0, eveningMissBoost: 0, weekendMissBoost: 0, stressMissBoost: 0 } });
    const r = await personalize(tf, { general, history });
    expect(r.coldStart).toBe(false);
    expect(r.missed.chosen).toBe('general');
    expect(r.missed.reason).toMatch(/not enough/);
  }, 120_000);
});
