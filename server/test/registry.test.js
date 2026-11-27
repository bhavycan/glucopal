import { describe, it, expect } from 'vitest';
import { mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelRegistry } from '../src/ai/models.js';
import { quickModels } from './helpers/models.js';

describe('ModelRegistry', () => {
  it('picks up models trained after the server started', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'late-models-'));
    const registry = new ModelRegistry({ dir });
    expect(await registry.general()).toBeNull();
    expect(await registry.forUser(1)).toBeNull();
    cpSync(await quickModels(), dir, { recursive: true });
    expect(await registry.general()).not.toBeNull();
    expect((await registry.forUser(1)).chosen).toEqual({ missed: 'general', glucose: 'general' });
  }, 180_000);
});
