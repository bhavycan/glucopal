// @vitest-environment node
// Real OCR on a photo-like prescription image, using the same local Tesseract language file the app serves.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPrescription } from './ocr.js';
import { parsePrescription } from './parsePrescription.js';

const langDir = fileURLToPath(new URL('../../public/tesseract/lang/', import.meta.url));
const hasLang = existsSync(`${langDir}eng.traineddata.gz`);
const image = readFileSync(fileURLToPath(new URL('./fixtures/prescription.png', import.meta.url)));

describe('prescription OCR', () => {
  it.skipIf(!hasLang)('reads the medicines off a prescription image', async () => {
    const progress = [];
    const { text, confidence } = await readPrescription(image, { onProgress: (p) => progress.push(p), paths: { langPath: langDir } });
    expect(confidence).toBeGreaterThan(0.6);
    expect(progress.at(-1)).toBe(1);
    const r = parsePrescription(text, { today: '2026-11-27' });
    expect(r.doctorName).toBe('Dr. Anjali Mehta');
    expect(r.items.map((i) => i.name)).toEqual(['Metformin', 'Glimepiride', 'Insulin glargine']);
    expect(r.items[0]).toMatchObject({ strength: '500 mg', times: ['08:00', '21:00'] });
    expect(r.items[2]).toMatchObject({ form: 'insulin', insulinType: 'long', units: 18, times: ['21:00'] });
    expect(r.endDate).toBe('2026-12-26');
  }, 120_000);
});
