import { describe, it, expect } from 'vitest';
import { applySafetyRules } from '../src/ai/rules.js';

const NOW = '2026-01-09T15:00:00.000Z';
const hist = (over = {}) => ({
  user: { diabetesType: 'type2', timezone: 'UTC' },
  medicines: [{ id: 1, name: 'Metformin', form: 'tablet' }, { id: 2, name: 'Glimepiride', form: 'tablet' }],
  doses: [],
  checkins: [],
  glucose: [],
  micro: [],
  ...over,
});
const labels = (h) => applySafetyRules({ history: h, now: NOW }).map((r) => r.label);

describe('safety rules', () => {
  it('flags a recent low reading', () => {
    expect(labels(hist({ glucose: [{ measuredAt: '2026-01-09T14:00:00.000Z', mgDl: 64, context: 'other' }] }))).toEqual(['low']);
    // a low 5 h ago with no newer reading is still inside the 6 h outlook window
    expect(labels(hist({ glucose: [{ measuredAt: '2026-01-09T10:00:00.000Z', mgDl: 64, context: 'other' }] }))).toEqual(['low']);
    expect(labels(hist({ glucose: [{ measuredAt: '2026-01-09T08:00:00.000Z', mgDl: 64, context: 'other' }] }))).toEqual([]);
  });

  it('flags shakiness + skipped meal after a glucose-lowering medicine', () => {
    const base = {
      doses: [{ id: 1, medicineId: 2, scheduledAt: '2026-01-09T08:00:00.000Z', status: 'taken', respondedAt: '2026-01-09T08:05:00.000Z' }],
      micro: [{ questionId: 'skipped_meal', answer: true, askedAt: '2026-01-09T13:00:00.000Z' }],
    };
    expect(labels(hist({ ...base, checkins: [{ date: '2026-01-09', answers: { shaky: true } }] }))).toEqual(['low']);
    // near miss: Metformin alone rarely causes lows
    expect(labels(hist({ ...base, doses: [{ ...base.doses[0], medicineId: 1 }], checkins: [{ date: '2026-01-09', answers: { shaky: true } }] }))).toEqual([]);
    // near miss: not shaky
    expect(labels(hist(base))).toEqual([]);
  });

  it('flags thirst + frequent urination after a missed dose', () => {
    const h = hist({
      doses: [{ id: 1, medicineId: 1, scheduledAt: '2026-01-09T08:00:00.000Z', status: 'skipped' }],
      checkins: [{ date: '2026-01-09', answers: { thirst: true, frequent_urination: true } }],
    });
    expect(labels(h)).toEqual(['high']);
    expect(labels({ ...h, doses: [{ ...h.doses[0], status: 'taken' }] })).toEqual([]);
  });
});
