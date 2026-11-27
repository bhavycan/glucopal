import { describe, it, expect } from 'vitest';
import { getTf } from '../src/tf.js';
import { missedDoseRows, MISSED_FEATURES } from '../src/features/missed.js';
import { combineRows } from '../src/split.js';
import { trainMissed, predictProba } from '../src/models/missed.js';
import { permutationImportance } from '../src/importance.js';
import { rocAuc } from '../src/metrics.js';
import { mulberry32 } from '../src/sim/random.js';
import { patient } from './helpers.js';

const habits = { baseMissRate: 0.04, weekendMissBoost: 0.25, eveningMissBoost: 0.2, lateRate: 0.1 };
const rows = combineRows([1, 2, 3, 4, 5, 6].map((seed) => missedDoseRows(patient({ seed, habits, days: 120 }))));

describe('missed-dose models', () => {
  for (const kind of ['logistic', 'mlp']) {
    it(`${kind} learns weekend/evening misses better than chance`, async () => {
      const tf = await getTf();
      const r = await trainMissed(tf, rows, { kind });
      expect(r.metrics.test.auc).toBeGreaterThan(0.65);
      expect(r.history.loss.length).toBeGreaterThan(1);
      expect(r.history.valLoss.length).toBe(r.history.loss.length);
      const p = predictProba(tf, r.model, r.norm, rows.X.slice(0, 3));
      expect(p.every((v) => v >= 0 && v <= 1)).toBe(true);
    }, 60_000);
  }

  it('finds that time of day / weekend matter most', async () => {
    const tf = await getTf();
    const r = await trainMissed(tf, rows, { kind: 'logistic' });
    const score = (X, y) => rocAuc(y, predictProba(tf, r.model, r.norm, X));
    const imp = permutationImportance(score, rows.X, rows.y, MISSED_FEATURES, { repeats: 2, seed: 1 });
    const top = imp.slice(0, 4).map((i) => i.feature);
    expect(top.some((f) => ['is_evening', 'is_weekend', 'hour_sin', 'hour_cos', 'slot_miss_rate_14d'].includes(f))).toBe(true);
  }, 60_000);

  it('cannot learn random labels', async () => {
    const tf = await getTf();
    const rng = mulberry32(5);
    const random = { ...rows, y: rows.y.map(() => (rng() < 0.15 ? 1 : 0)) };
    const r = await trainMissed(tf, random, { kind: 'logistic' });
    expect(Math.abs(r.metrics.test.auc - 0.5)).toBeLessThan(0.15);
  }, 60_000);
});
