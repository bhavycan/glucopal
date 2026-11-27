import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractUciArchive, unlzw } from '../src/data/archive.js';

const fixture = (f) => fileURLToPath(new URL(`./fixtures/archives/${f}`, import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), 'uci-x-'));

describe('UCI archive extraction', () => {
  it('extracts data-NN files from a flat zip', () => {
    const out = tmp();
    expect(extractUciArchive(fixture('uci-flat.zip'), out)).toBe(2);
    expect(readdirSync(out).sort()).toEqual(['data-01', 'data-02']);
  });

  it('extracts data-NN files from a zip holding a .tar.Z (Unix compress)', () => {
    const out = tmp();
    expect(extractUciArchive(fixture('uci-nested.zip'), out)).toBe(3);
    const original = readFileSync(new URL('./fixtures/uci-data-01.txt', import.meta.url), 'utf8');
    expect(readFileSync(join(out, 'data-01'), 'utf8')).toBe(original);
    expect(readFileSync(join(out, 'data-03'), 'utf8').split('\n').length).toBeGreaterThan(600);
  });

  it('rejects data that is not .Z', () => {
    expect(() => unlzw(Buffer.from('hello'))).toThrow(/not a \.Z/);
  });
});
