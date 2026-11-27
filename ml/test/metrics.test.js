import { describe, it, expect } from 'vitest';
import { confusionMatrix, perClass, accuracy, rocAuc, macroF1 } from '../src/metrics.js';

describe('metrics', () => {
  const cm = confusionMatrix([0, 1, 2, 2], [0, 2, 2, 1], 3);
  it('builds a confusion matrix (rows = truth)', () => {
    expect(cm).toEqual([[1, 0, 0], [0, 0, 1], [0, 1, 1]]);
  });
  it('computes per-class precision, recall and f1', () => {
    const pc = perClass(cm);
    expect(pc[2]).toMatchObject({ precision: 0.5, recall: 0.5, f1: 0.5, support: 2 });
    expect(pc[1]).toMatchObject({ precision: 0, recall: 0, f1: 0, support: 1 });
    expect(accuracy(cm)).toBe(0.5);
    expect(macroF1(cm)).toBeCloseTo((1 + 0 + 0.5) / 3);
  });
  it('computes ROC AUC', () => {
    expect(rocAuc([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8])).toBe(0.75);
    expect(rocAuc([0, 1, 0, 1], [0.1, 0.9, 0.2, 0.8])).toBe(1);
    expect(rocAuc([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5])).toBe(0.5);
  });
});
