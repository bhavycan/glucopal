// Builds the general models from the external datasets + simulated patients. Usage: npm run pretrain [-- --quick]
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPretrain } from '../src/pretrain.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const quick = process.argv.includes('--quick');
const started = Date.now();
const report = await runPretrain({
  outDir: process.env.GLUCOPAL_MODELS_DIR || join(root, 'server', 'data', 'models'),
  rawDir: process.env.GLUCOPAL_RAW_DIR || join(root, 'data', 'raw'),
  cohortSize: quick ? 8 : 40,
  days: quick ? 45 : 90,
  quick,
  log: (m) => console.log(`  ${m}`),
});
const pct = (v) => `${Math.round(v * 100)}%`;
console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s on ${report.backend}`);
for (const d of report.datasets) console.log(`  ${d.used ? '✓' : '–'} ${d.name}: ${d.patients} patients`);
const m = report.missed.candidates;
console.log(`  Missed dose: logistic AUC ${m.logistic.auc.toFixed(2)}, MLP AUC ${m.mlp.auc.toFixed(2)} → using ${report.missed.chosen}`);
const g = report.glucose.candidates;
console.log(`  Glucose: dense macro-F1 ${g.dense.macroF1.toFixed(2)}, LSTM ${g.lstm.macroF1.toFixed(2)} (always-normal ${report.glucose.majorityBaseline.macroF1.toFixed(2)}) → using ${report.glucose.chosen}`);
if (report.pima) console.log(`  Pima warm-up: accuracy ${pct(report.pima.accuracy)}, AUC ${report.pima.auc.toFixed(2)}`);
