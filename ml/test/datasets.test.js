import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseUci, loadUciDir } from '../src/data/uci.js';
import { parsePima } from '../src/data/pima.js';

const fixture = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('UCI diabetes parser', () => {
  const h = parseUci(fixture('uci-data-01.txt'), { patientId: 1 });

  it('reads insulin doses and glucose readings, skipping malformed lines', () => {
    expect(h.user).toEqual({ diabetesType: 'type1', timezone: 'UTC' });
    expect(h.glucose).toHaveLength(16);
    expect(h.doses).toHaveLength(20);
    expect(h.doses.every((d) => d.status === 'taken')).toBe(true);
    expect(h.medicines.map((m) => m.insulinType)).toEqual(['rapid', 'long', 'long']);
  });

  it('maps code 58 to a fasting reading at the right time', () => {
    expect(h.glucose[0]).toMatchObject({ measuredAt: '1991-04-21T07:35:00.000Z', context: 'fasting' });
    expect(h.glucose.find((g) => g.measuredAt === '1991-04-21T11:50:00.000Z').context).toBe('before_meal');
  });

  it('turns hypo symptoms, meals and exercise into check-in answers', () => {
    const day = h.checkins.find((c) => c.date === '1991-04-22');
    expect(day.answers).toMatchObject({ shaky: true, carbs_level: 'high', exercise_minutes: 60 });
  });

  it('loads every data-NN file from a folder, or nothing if it is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'uci-'));
    copyFileSync(new URL('./fixtures/uci-data-01.txt', import.meta.url), join(dir, 'data-01'));
    copyFileSync(new URL('./fixtures/uci-data-01.txt', import.meta.url), join(dir, 'data-02'));
    expect(loadUciDir(dir)).toHaveLength(2);
    expect(loadUciDir(join(dir, 'nope'))).toEqual([]);
  });
});

describe('Pima parser', () => {
  it('reads 8 features and a 0/1 outcome, with or without a header', () => {
    const text = fixture('pima-sample.csv');
    const a = parsePima(text);
    expect(a.featureNames).toHaveLength(8);
    expect(a.X).toHaveLength(20);
    expect(a.X[0]).toEqual([6, 148, 72, 35, 0, 33.6, 0.627, 50]);
    expect(a.y.slice(0, 2)).toEqual([1, 0]);
    const b = parsePima(`Pregnancies,Glucose,BloodPressure,SkinThickness,Insulin,BMI,DiabetesPedigreeFunction,Age,Outcome\n${text}`);
    expect(b.X).toEqual(a.X);
  });
});
