import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import * as tf from '@tensorflow/tfjs';
import { api } from '../api.js';
import { loadRecognizer, embedSource, __setTestEngine } from './pills.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));

// Two taught pills whose photos point in clearly different directions.
const unit = (k) => Array.from({ length: 512 }, (_, i) => (i % 7 === k ? 1 : 0.01 * Math.sin(i * (k + 1))));
const jitter = (v, s) => v.map((x, i) => x + 0.02 * Math.cos(i * s));
const taught = [
  { medicineId: 1, name: 'Metformin', strength: '500 mg', embeddings: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => jitter(unit(0), s)), thumbs: [] },
  { medicineId: 2, name: 'Glimepiride', strength: '1 mg', embeddings: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => jitter(unit(3), s)), thumbs: [] },
];

beforeAll(async () => { await tf.setBackend('cpu'); await tf.ready(); });
beforeEach(() => {
  api.mockReset();
  // "Photos" in these tests are plain objects naming which pill they show.
  __setTestEngine({ tf, embed: async (source) => jitter(unit(source.shows), 99) });
});

describe('pill recognizer in the browser', () => {
  it('recognises a photo of a taught pill', async () => {
    api.mockResolvedValue(taught);
    const r = await loadRecognizer();
    expect(api).toHaveBeenCalledWith('/api/pills/samples');
    const out = await r.classify({ shows: 3 });
    expect(out).toMatchObject({ status: 'match', medicineId: 2 });
    expect(r.medicines).toEqual([{ medicineId: 1, name: 'Metformin', strength: '500 mg', photos: 10 }, { medicineId: 2, name: 'Glimepiride', strength: '1 mg', photos: 10 }]);
  });

  it('calls an unrelated object unknown', async () => {
    api.mockResolvedValue(taught);
    const r = await loadRecognizer();
    expect((await r.classify({ shows: 5 })).status).toBe('unknown');
  });

  it('is untrained when nothing was taught, without loading MobileNet', async () => {
    api.mockResolvedValue([]);
    const embed = vi.fn();
    __setTestEngine({ tf, embed });
    const r = await loadRecognizer();
    expect((await r.classify({ shows: 0 })).status).toBe('untrained');
    expect(embed).not.toHaveBeenCalled();
    expect(await r.accuracy()).toEqual({ accuracy: 0, n: 0 });
  });

  it('reports held-out accuracy on the taught photos', async () => {
    api.mockResolvedValue(taught);
    const r = await loadRecognizer();
    expect(await r.accuracy()).toEqual({ accuracy: 1, n: 4 });
  });

  it('embeds a source through the engine', async () => {
    expect(await embedSource({ shows: 0 })).toHaveLength(512);
  });
});
