import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTf } from '../src/tf.js';
import { saveModel, loadModel } from '../src/modelStore.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'model-'));

describe('model store', () => {
  it('round-trips a model and its metadata', async () => {
    const tf = await getTf();
    const m = tf.sequential({ layers: [tf.layers.dense({ units: 2, inputShape: [3], activation: 'softmax' })] });
    const x = tf.tensor2d([[1, 2, 3], [0, -1, 0.5]]);
    const before = await m.predict(x).array();
    const dir = join(tmp(), 'm');
    await saveModel(m, dir, { kind: 'test', norm: { mean: [1], std: [2] } });
    const loaded = await loadModel(dir);
    expect(loaded.meta).toEqual({ kind: 'test', norm: { mean: [1], std: [2] } });
    const after = await loaded.model.predict(x).array();
    expect(after[0][0]).toBeCloseTo(before[0][0], 6);
    expect(after[1][1]).toBeCloseTo(before[1][1], 6);
  });

  it('returns null for a missing or corrupt model', async () => {
    expect(await loadModel(join(tmp(), 'nothing'))).toBeNull();
    const dir = tmp();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'model.json'), '{not json');
    expect(await loadModel(dir)).toBeNull();
  });
});
