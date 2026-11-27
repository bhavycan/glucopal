import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPretrain } from '../src/pretrain.js';
import { virtualCohort } from '../src/cohort.js';
import { loadModel } from '../src/modelStore.js';

describe('virtualCohort', () => {
  it('makes a mixed, reproducible group of patients', () => {
    const a = virtualCohort({ n: 6, days: 10, seed: 3 });
    expect(a).toHaveLength(6);
    expect(new Set(a.map((h) => h.user.diabetesType))).toEqual(new Set(['type1', 'type2']));
    expect(virtualCohort({ n: 6, days: 10, seed: 3 })).toEqual(a);
  });
});

describe('runPretrain', () => {
  it('trains, saves both general models and writes the AI Lab report', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'pretrain-'));
    const rawDir = fileURLToPath(new URL('./fixtures/raw', import.meta.url));
    const report = await runPretrain({ outDir, rawDir, cohortSize: 4, days: 40, quick: true });
    const saved = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'));
    expect(saved).toEqual(JSON.parse(JSON.stringify(report)));
    expect(report.datasets.find((d) => d.name.startsWith('UCI'))).toMatchObject({ kind: 'external', used: true, patients: 1 });
    expect(report.datasets.find((d) => d.kind === 'simulated')).toMatchObject({ used: true, patients: 4 });
    expect(['logistic', 'mlp']).toContain(report.missed.chosen);
    expect(Object.keys(report.missed.candidates).sort()).toEqual(['logistic', 'mlp']);
    expect(report.missed.candidates.logistic).toHaveProperty('auc');
    expect(report.missed.candidates.mlp.history.loss.length).toBeGreaterThan(0);
    expect(report.missed.importance.length).toBe(report.missed.features.length);
    expect(['dense', 'lstm']).toContain(report.glucose.chosen);
    expect(report.glucose.candidates.lstm.perClass).toHaveLength(3);
    expect(report.glucose.majorityBaseline).toHaveProperty('macroF1');
    expect(report.pima.weights).toHaveLength(8);
    const m = await loadModel(join(outDir, 'general', 'missed'));
    const g = await loadModel(join(outDir, 'general', 'glucose'));
    expect(m.meta.kind).toBe(report.missed.chosen);
    expect(g.meta.kind).toBe(report.glucose.chosen);
    expect(m.meta.norm.mean).toHaveLength(report.missed.features.length);
  }, 180_000);
});
