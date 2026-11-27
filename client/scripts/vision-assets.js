// Downloads the vision AI assets once, so pill recognition and prescription OCR run with no internet:
//   client/public/models/mobilenet_v1_0.50_224/  MobileNet v1 (ImageNet) weights for pill recognition
//   client/public/tesseract/                     Tesseract.js worker, WebAssembly core and English language data
// Usage: npm run vision-assets   (safe to re-run: files already present are kept)
import { existsSync, mkdirSync, readdirSync, copyFileSync, writeFileSync, statSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public');
const require = createRequire(import.meta.url);

const MOBILENET = 'mobilenet_v1_0.50_224';
const MOBILENET_URL = `https://storage.googleapis.com/tfjs-models/tfjs/${MOBILENET}/model.json`;
const ENG_URL = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';

const kb = (p) => `${Math.round(statSync(p).size / 1024)} KB`;

async function download(url, dest) {
  if (existsSync(dest)) { console.log(`  already present  ${dest}`); return; }
  mkdirSync(dirname(dest), { recursive: true });
  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    throw new Error(`Could not reach ${url} (${err.message}). Check your internet connection and run npm run vision-assets again.`);
  }
  if (!res.ok) throw new Error(`Download failed: ${url} → HTTP ${res.status}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`  downloaded       ${dest} (${kb(dest)})`);
}

function copy(src, dest) {
  if (existsSync(dest)) { console.log(`  already present  ${dest}`); return; }
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  console.log(`  copied           ${dest} (${kb(dest)})`);
}

async function mobilenet() {
  console.log('MobileNet (pill recognition):');
  const dir = join(publicDir, 'models', MOBILENET);
  const modelJson = join(dir, 'model.json');
  await download(MOBILENET_URL, modelJson);
  const { weightsManifest } = JSON.parse(readFileSync(modelJson, 'utf8'));
  const base = MOBILENET_URL.slice(0, MOBILENET_URL.lastIndexOf('/') + 1);
  for (const group of weightsManifest) {
    for (const p of group.paths) {
      if (!existsSync(join(dir, `${p}.bin`))) await download(base + p, join(dir, p));
    }
  }
  binExtensions(dir);
}

/**
 * Give the weight files a .bin extension. The Android app's web server (Capacitor) answers any path
 * without an extension with index.html, which would hand TensorFlow a web page instead of weights.
 */
function binExtensions(dir) {
  const file = join(dir, 'model.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  let changed = false;
  for (const group of json.weightsManifest) {
    group.paths = group.paths.map((p) => {
      if (p.endsWith('.bin')) return p;
      if (existsSync(join(dir, p))) renameSync(join(dir, p), join(dir, `${p}.bin`));
      changed = true;
      return `${p}.bin`;
    });
  }
  if (changed) {
    writeFileSync(file, JSON.stringify(json));
    console.log('  renamed weight files to *.bin (needed by the Android app)');
  }
}

async function tesseract() {
  console.log('Tesseract (prescription OCR):');
  const dir = join(publicDir, 'tesseract');
  const tjsDist = dirname(require.resolve('tesseract.js/dist/worker.min.js'));
  copy(join(tjsDist, 'worker.min.js'), join(dir, 'worker.min.js'));
  const coreDir = dirname(require.resolve('tesseract.js-core/package.json'));
  for (const f of readdirSync(coreDir).filter((x) => /^tesseract-core.*\.(js|wasm)$/.test(x))) {
    copy(join(coreDir, f), join(dir, 'core', f));
  }
  await download(ENG_URL, join(dir, 'lang', 'eng.traineddata.gz'));
}

try {
  await mobilenet();
  await tesseract();
  console.log('\nVision assets ready.');
} catch (err) {
  console.error(`\n${err.message}`);
  process.exit(1);
}
