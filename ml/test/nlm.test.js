import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseNlmXml, choosePillCheckSet } from '../src/vision/nlm.js';

const xml = readFileSync(fileURLToPath(new URL('./fixtures/nlm/images.xml', import.meta.url)), 'latin1');

describe('NLM pill image catalogue', () => {
  it('reads each image with its product, file type and size', () => {
    const images = parseNlmXml(xml);
    expect(images).toHaveLength(6);
    expect(images.filter((i) => i.ndc === '000876060')).toHaveLength(3);
    expect(images.find((i) => i.file === '!!XUD84WEVV5WVC6O1OD9DS0!DBV6X.JPG')).toMatchObject({ ndc: '000876060', name: 'METFORMIN', type: 'JPG', size: 518109 });
    expect(images.some((i) => i.type === 'CR2')).toBe(true);
  });

  it('picks products with two small JPEG photos, the same way every time', () => {
    const images = parseNlmXml(xml);
    const set = choosePillCheckSet(images, { taught: 1, unknown: 1, maxBytes: 1_500_000 });
    expect(set.taught).toHaveLength(1);
    expect(set.unknown).toHaveLength(1);
    for (const p of [...set.taught, ...set.unknown]) {
      expect(p.photos).toHaveLength(2);
      expect(p.photos.every((f) => f.type === 'JPG' && f.size <= 1_500_000)).toBe(true);
    }
    expect(choosePillCheckSet(images, { taught: 1, unknown: 1, maxBytes: 1_500_000 })).toEqual(set);
    expect(new Set([...set.taught, ...set.unknown].map((p) => p.ndc)).size).toBe(2);
  });
});
