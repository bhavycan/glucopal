import { describe, it, expect } from 'vitest';
import { parsePrescription } from './parsePrescription.js';

const today = '2026-11-27';
const parse = (text) => parsePrescription(text, { today });
const one = (line) => parse(line).items[0];

describe('parsePrescription', () => {
  it('finds the doctor', () => {
    expect(parse('Dr. Anjali Mehta\nCity Clinic').doctorName).toBe('Dr. Anjali Mehta');
    expect(parse('Dr Anjali Mehta MBBS').doctorName).toBe('Dr. Anjali Mehta');
  });

  it('reads a tablet with Indian 1-0-1 timing and a duration', () => {
    const r = parse('Tab. Metformin 500 mg 1-0-1 x 30 days');
    expect(r.items).toEqual([{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] }]);
    expect(r.startDate).toBe('2026-11-27');
    expect(r.endDate).toBe('2026-12-26');
  });

  it('reads once-daily wording and a strength without a space', () => {
    expect(one('Glimepiride 1mg OD before breakfast')).toMatchObject({ name: 'Glimepiride', strength: '1 mg', times: ['08:00'] });
    expect(one('Sitagliptin 100 mg once daily').times).toEqual(['08:00']);
  });

  it('maps common frequency words to dose times', () => {
    for (const w of ['BD', 'twice daily', 'BID']) expect(one(`Metformin 500 mg ${w}`).times).toEqual(['08:00', '20:00']);
    for (const w of ['TDS', 'thrice daily']) expect(one(`Metformin 500 mg ${w}`).times).toEqual(['08:00', '14:00', '20:00']);
    for (const w of ['HS', 'at bedtime', 'at night']) expect(one(`Metformin 500 mg ${w}`).times).toEqual(['21:00']);
    expect(one('Metformin 500 mg 1-1-1').times).toEqual(['08:00', '14:00', '21:00']);
    expect(one('Metformin 500 mg 0-0-1').times).toEqual(['21:00']);
    expect(one('Metformin 500 mg at 9 pm').times).toEqual(['21:00']);
  });

  it('reads insulin with units and type', () => {
    expect(one('Inj. Insulin glargine 18 units at bedtime')).toEqual({ name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['21:00'] });
    expect(one('Inj. Insulin aspart 6 units TDS before meals')).toMatchObject({ name: 'Insulin aspart', insulinType: 'rapid', units: 6 });
    expect(one('Lispro 4 u before lunch').insulinType).toBe('rapid');
  });

  it('reads capsules', () => {
    expect(one('Cap. Pioglitazone 15 mg OD')).toMatchObject({ name: 'Pioglitazone', form: 'capsule', doseText: '1 capsule' });
  });

  it('copes with OCR mistakes in names', () => {
    expect(one('Tab. Metf0rmin 500 mg BD').name).toBe('Metformin');
  });

  it('reads an unknown medicine after Tab.', () => {
    expect(one('Tab. Zydus 10 mg OD')).toMatchObject({ name: 'Zydus', form: 'tablet', strength: '10 mg' });
  });

  it('reads several medicines and takes timing from the next line', () => {
    const r = parse('Rx\n1. Tab. Metformin 500 mg\n   twice daily after food\n2. Tab. Glimepiride 2 mg OD');
    expect(r.items.map((i) => [i.name, i.times])).toEqual([['Metformin', ['08:00', '20:00']], ['Glimepiride', ['08:00']]]);
  });

  it('finds nothing in text that is not a prescription', () => {
    expect(parse('Grocery list\nmilk\nbread 2 loaves').items).toEqual([]);
  });
});
