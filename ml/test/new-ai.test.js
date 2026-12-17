import { describe, it, expect } from 'vitest';
import { getTf } from '../src/tf.js';
import { glucoseRows, glucoseFeatures, GLUCOSE_FEATURES } from '../src/features/glucose.js';
import { missedDoseRows } from '../src/features/missed.js';
import { trainGlucose } from '../src/models/glucose.js';
import { trainMissed } from '../src/models/missed.js';
import { simulateTwin, coverageAt, fitTwin, summarizeCurve } from '../src/twin.js';
import { explainGlucose, explainMissed, applyScenario, whatIfModel, GLUCOSE_GROUPS } from '../src/explain.js';
import { evaluateIntentModel, understand, tokenize, extractEntities, levenshtein } from '../src/nlp/intent.js';
import { glucoseMetrics, agpProfile, detectAnomalies, adherenceSummary, narrative } from '../src/report.js';
import { foodsFromProbs, estimateCarbs } from '../src/vision/food.js';
import { patient } from './helpers.js';

describe('digital twin', () => {
  it('a meal raises the curve and a walk lowers it', () => {
    const base = simulateTwin({ diabetesType: 'type2', startG: 130, coverage: 0.8 });
    const meal = simulateTwin({ diabetesType: 'type2', startG: 130, coverage: 0.8, scenario: { meal: { atMin: 0, carbs: 80 } } });
    const walk = simulateTwin({ diabetesType: 'type2', startG: 130, coverage: 0.8, scenario: { meal: { atMin: 0, carbs: 80 }, exercise: { atMin: 30, minutes: 40 } } });
    expect(base.points).toHaveLength(25);
    expect(meal.summary.peak).toBeGreaterThan(base.summary.peak + 30);
    expect(walk.summary.peak).toBeLessThan(meal.summary.peak);
  });

  it('rapid insulin without food can go low for type 1', () => {
    const r = simulateTwin({ diabetesType: 'type1', startG: 110, coverage: 0.9, scenario: { rapid: { atMin: 0, units: 8 } } });
    expect(r.summary.goesLow).toBe(true);
  });

  it('coverage replays real doses: missing doses lowers it', () => {
    const h = patient({ days: 10, seed: 3 });
    const at = h.doses.at(-1).scheduledAt;
    const good = coverageAt(h, at);
    const bad = coverageAt({ ...h, doses: h.doses.map((d) => ({ ...d, status: 'skipped' })) }, at);
    expect(good).toBeGreaterThan(bad);
    expect(bad).toBeGreaterThanOrEqual(0);
  });

  it('calibration never makes the fit worse', () => {
    const fit = fitTwin(patient({ days: 30, seed: 5 }));
    expect(fit.calibrated).toBe(true);
    expect(fit.rmseAfter).toBeLessThanOrEqual(fit.rmseBefore);
  });

  it('summarises time in range', () => {
    const s = summarizeCurve([{ min: 0, mgDl: 60 }, { min: 15, mgDl: 100 }, { min: 30, mgDl: 200 }, { min: 45, mgDl: 150 }]);
    expect(s.timeInRange).toBe(0.5);
    expect(s.goesLow && s.goesHigh).toBe(true);
  });
});

describe('explainable AI', () => {
  const cohort = [1, 2].map((seed) => patient({ type: 'type1', seed, days: 40 }));
  it('explains a glucose prediction and the scenario edits move the model', async () => {
    const tf = await getTf();
    const rows = glucoseRows(cohort[0]);
    const trained = await trainGlucose(tf, rows, { kind: 'dense', epochs: 8 });
    const f = glucoseFeatures(cohort[1], cohort[1].glucose.at(-1).measuredAt);
    const ex = explainGlucose(tf, trained, f);
    expect(ex.contributions).toHaveLength(GLUCOSE_GROUPS.length);
    expect(ex.probs.low + ex.probs.normal + ex.probs.high).toBeCloseTo(1, 4);
    const x2 = applyScenario(f.x, { meal: { carbs: 120 }, exercise: { minutes: 30 }, skipBasal: true });
    expect(x2[GLUCOSE_FEATURES.indexOf('carbs_level')]).toBe(2);
    expect(x2[GLUCOSE_FEATURES.indexOf('missed_dose_6h')]).toBe(1);
    const out = whatIfModel(tf, trained, f, [{}, { meal: { carbs: 120 } }]);
    expect(out).toHaveLength(2);
  }, 60_000);

  it('explains a missed-dose prediction', async () => {
    const tf = await getTf();
    const rows = missedDoseRows(cohort[0]);
    const trained = await trainMissed(tf, rows, { kind: 'logistic', epochs: 5 });
    const ex = explainMissed(tf, trained, rows.X[rows.X.length - 1]);
    expect(ex.prob).toBeGreaterThanOrEqual(0);
    expect(ex.contributions.length).toBeGreaterThan(5);
  }, 60_000);
});

describe('Ask GlucoPal (NLP)', () => {
  it('the intent classifier is accurate on held-out sentences', () => {
    const ev = evaluateIntentModel();
    expect(ev.accuracy).toBeGreaterThan(0.85);
    expect(ev.macroF1).toBeGreaterThan(0.8);
  });

  const meds = [{ id: 1, name: 'Metformin', form: 'tablet' }, { id: 2, name: 'Glimepiride', form: 'tablet' }];
  it.each([
    ['my sugar is 145 after lunch', 'log_glucose'],
    ['I took my metformn', 'took_dose'],
    ['I forgot glimepiride tonight', 'skip_dose'],
    ['will I go low today?', 'outlook'],
    ['why is my risk high', 'explain'],
    ['what if I eat pizza', 'what_if'],
    ['make a report for my doctor', 'report'],
    ['I feel shaky', 'symptom'],
    ['when is my next dose', 'next_dose'],
    ['how am I doing this week', 'adherence'],
    ['132', 'log_glucose'],
  ])('"%s" → %s', (text, intent) => {
    expect(understand(text, { medicines: meds }).intent).toBe(intent);
  });

  it('extracts entities, fuzzy-matching misspelt medicines', () => {
    const e = extractEntities('took metformn after lunch, sugar 7.8 mmol', { medicines: meds });
    expect(e.medicine.name).toBe('Metformin');
    expect(e.glucose.mgDl).toBe(140);
    expect(e.context).toBe('after_meal');
    expect(extractEntities('what if I eat pizza and walk 20 minutes').food.carbs).toBe(70);
    expect(extractEntities('walk 20 minutes').exercise.minutes).toBe(20);
    expect(tokenize('Sugar is 145!')).toEqual(['sugar', 'is', '<num>']);
    expect(levenshtein('metformn', 'metformin')).toBe(1);
  });
});

describe('doctor report maths', () => {
  it('computes consensus metrics and GMI', () => {
    const m = glucoseMetrics([60, 100, 150, 200]);
    expect(m.tir).toBe(0.5);
    expect(m.tbr).toBe(0.25);
    expect(m.gmi).toBeCloseTo(3.31 + 0.02392 * 127.5, 1);
  });

  it('builds an AGP, flags anomalies and writes a narrative', () => {
    const h = patient({ days: 30, seed: 9 });
    const agp = agpProfile(h.glucose, 'UTC');
    expect(agp).toHaveLength(24);
    expect(agp.some((x) => x.p50 != null)).toBe(true);
    const odd = [...h.glucose, { measuredAt: '2026-01-30T07:35:00.000Z', mgDl: 340, context: 'fasting' }];
    const an = detectAnomalies(odd);
    expect(an.some((a) => a.mgDl === 340)).toBe(true);
    const adh = adherenceSummary(h, '2026-01-01', '2026-02-01');
    expect(adh.rate).toBeGreaterThan(0.5);
    const text = narrative({ metrics: glucoseMetrics(h.glucose.map((g) => g.mgDl)), adherence: adh, anomalies: an, days: 30 });
    expect(text.join(' ')).toMatch(/in range/);
  });
});

describe('meal recognition', () => {
  it('maps ImageNet probabilities to foods and carbs', () => {
    const probs = Array(1000).fill(0);
    probs[963] = 0.7;
    probs[934] = 0.1;
    const { foods } = foodsFromProbs(probs);
    expect(foods[0].name).toBe('Pizza');
    expect(estimateCarbs(foods)).toBe(70);
    probs[934] = 0.6;
    expect(estimateCarbs(foodsFromProbs(probs).foods)).toBeLessThan(70);
  });
});
