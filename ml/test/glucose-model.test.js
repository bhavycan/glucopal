import { describe, it, expect } from 'vitest';
import { getTf } from '../src/tf.js';
import { glucoseRows } from '../src/features/glucose.js';
import { combineRows } from '../src/split.js';
import { trainGlucose, predictGlucose } from '../src/models/glucose.js';
import { patient } from './helpers.js';

const cohort = [1, 2, 3].map((seed) => patient({ type: 'type1', seed, days: 60 }))
  .concat([4, 5, 6].map((seed) => patient({ type: 'type2', seed, days: 60, habits: { baseMissRate: 0.1, eveningMissBoost: 0.15 } })));
const rows = combineRows(cohort.map(glucoseRows));

describe('glucose models', () => {
  for (const kind of ['dense', 'lstm']) {
    it(`${kind} beats always-normal on macro-F1 and reports low recall`, async () => {
      const tf = await getTf();
      const r = await trainGlucose(tf, rows, { kind });
      expect(r.metrics.test.macroF1).toBeGreaterThan(r.metrics.majorityBaseline.macroF1);
      expect(typeof r.metrics.test.perClass[0].recall).toBe('number');
      const [p] = predictGlucose(tf, r.model, r.norm, kind, { X: rows.X.slice(0, 1), seq: rows.seq.slice(0, 1) });
      expect(p.low + p.normal + p.high).toBeCloseTo(1, 4);
    }, 120_000);
  }

  it('class weights help find the rare lows', async () => {
    const tf = await getTf();
    const lowRecall = async (classWeights) => {
      const r = await trainGlucose(tf, rows, { kind: 'dense', classWeights });
      return r.metrics.test.perClass[0].recall + r.metrics.val.perClass[0].recall;
    };
    expect(await lowRecall(true)).toBeGreaterThanOrEqual(await lowRecall(false));
  }, 120_000);
});
