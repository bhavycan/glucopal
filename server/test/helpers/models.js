import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPretrain } from '@glucopal/ml';

let cached = null;
/** Quick general models in a temp dir, shared by the tests in one file. */
export async function quickModels() {
  if (cached) return cached;
  const outDir = mkdtempSync(join(tmpdir(), 'gp-models-'));
  const rawDir = fileURLToPath(new URL('../../../ml/test/fixtures/raw', import.meta.url));
  await runPretrain({ outDir, rawDir, cohortSize: 4, days: 40, quick: true });
  cached = outDir;
  return outDir;
}
