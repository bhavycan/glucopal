# GlucoPal Plan 3 of 4: Vision AI and Remaining Extras Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish every spec feature still missing: pill recognition with MobileNet transfer learning (teach, scan, confirm a dose), prescription OCR that pre-fills the form, the optional extras (k-means habit profiles, an NLM pill-photo sanity check), and a plain `npm install` that works on Windows.

**Architecture:** Vision maths lives in `ml/src/vision/` as pure functions that take `tf`, so Node tests and the browser share it (exported as `@glucopal/ml/vision`, which never imports Node modules). The browser runs a frozen MobileNet v1 0.50 cut at `conv_pw_13_relu` + global average pooling as a 512-number feature extractor, trains a small softmax head on the user's own pill photos in seconds, and rejects unknown objects by cosine similarity to the taught photos. Only embeddings and tiny thumbnails are stored on the server (`pill_samples`). OCR runs fully in the browser with Tesseract.js and local assets; a pure parser turns the text into the existing `PrescriptionForm` `initial` shape.

**Tech Stack:** @tensorflow/tfjs 4.22 (browser + Node, pure JS), MobileNet v1 0.50 224 weights from `storage.googleapis.com/tfjs-models`, tesseract.js 7 with `eng` 4.0.0_best_int traineddata, jpeg-js (Node-only decode for the NLM check), existing Express/SQLite/React/Vitest.

**Spec:** `docs/superpowers/specs/2026-11-24-glucopal-design.md` (sections 3, 5, 6, 8.3, 9.3, 9.5, 11 step 3, 12a, 12b, 12c). Plans 1 and 2 are implemented.

## Global Constraints

- No external AI APIs and no internet at demo time. `npm run vision-assets` downloads MobileNet + Tesseract assets once into `client/public/models/` and `client/public/tesseract/` (git-ignored, excluded from PWA precache).
- Pill recognition covers the user's **own registered tablets/capsules only**; insulin cannot be taught or scanned.
- Teaching needs **10–40 photos** per medicine (spec: 10–20 photos; capture defaults to 15).
- Embedding: 512 numbers, L2-normalised. Decision rule, in order: no taught medicines → `untrained`; best cosine similarity to any taught photo < `SIMILARITY_MIN` → `unknown` ("This doesn't look like one of your medicines"); head probability < `CONFIDENCE_MIN` → `unsure` ("Not sure, try better light"); else `match`. Initial values `SIMILARITY_MIN = 0.80`, `CONFIDENCE_MIN = 0.70`; Task 8 may recalibrate them and must record the evidence.
- A scan never answers a dose by itself: the user taps to confirm, and a confirmed scan posts `{ action: 'taken', confirmedByScan: true }` to the existing respond endpoint.
- OCR only pre-fills; the user reviews and saves. Copy: "Check every field before saving. Scanning can misread handwriting."
- Not medical advice; never suggest doses. Existing footer stays.
- This copy of the project has no git repository, so tasks end with a test run instead of a commit.

## Review Focus

1. **Camera denied, missing, or page served over plain HTTP on a phone:** every camera screen offers "Choose photos" (file input, `capture="environment"`) and still works. Test in Task 5 and Task 6.
2. **An object that is not one of the user's pills, or a dark/blurry frame:** status `unknown` or `unsure`, never a confident wrong match, and no "Log as taken" button. Test in Task 2 and Task 6.
3. **Scanning a different pill than the dose being confirmed:** warn "This looks like X, not Y" and do not confirm. Test in Task 6.
4. **A taught medicine is stopped or its prescription deleted:** its samples disappear from `GET /api/pills/samples` and the scanner stops offering it. Test in Task 3.
5. **OCR on a photo that is not a prescription (or unreadable text):** the form keeps what the user typed and shows "Couldn't find any medicines in that photo. Fill the form by hand." Test in Task 7.

---

### Task 1: Plain install, vision assets and package wiring

**Files:**
- Create: `.npmrc`, `client/scripts/vision-assets.js`
- Modify: `package.json` (scripts `vision-assets`, `setup`), `client/package.json` (deps), `ml/package.json` (`exports`), `client/vite.config.js` (`workbox.globIgnores`), `.gitignore`, `README.md`

**Interfaces:**
- Produces: assets served at `/models/mobilenet_v1_0.50_224/model.json`, `/tesseract/worker.min.js`, `/tesseract/core/` (tesseract.js-core files), `/tesseract/lang/eng.traineddata.gz`; package subpath `@glucopal/ml/vision`.

- [ ] **Step 1:** Add `.npmrc` with `ignore-scripts=true` (better-sqlite3 13 ships prebuilt binaries, but npm runs `node-gyp rebuild` from the lockfile and needs Visual Studio; tfjs-node is optional and falls back to pure tfjs).
- [ ] **Step 2:** Delete `node_modules`, run `npm install`, then `npm test` and `npm run build -w client`. Expected: install exits 0 without node-gyp; all tests pass; build succeeds (esbuild works without its postinstall). If the build fails, add `"postinstall"`-free fix: document `npm rebuild esbuild` in README instead and keep `.npmrc`.
- [ ] **Step 3:** Add client deps `@tensorflow/tfjs@^4.22.0`, `tesseract.js@^7.0.0`; ml devDep `jpeg-js`. Add to `ml/package.json`: `"exports": { ".": "./src/index.js", "./vision": "./src/vision/index.js" }` and client dep `"@glucopal/ml": "*"`.
- [ ] **Step 4:** Write `client/scripts/vision-assets.js` (Node, no deps): download `model.json` from `https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.50_224/model.json` and every file in its `weightsManifest[].paths`; copy `tesseract.js/dist/worker.min.js` and all of `tesseract.js-core/*.{js,wasm}`; download `https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz`. Skip files that already exist; print each file and size; exit 1 with a clear message on network failure.
- [ ] **Step 5:** Root scripts: `"vision-assets": "node client/scripts/vision-assets.js"`, `"setup": "npm run data && npm run vision-assets && npm run pretrain && npm run seed"`. `.gitignore`: `/client/public/models/`, `/client/public/tesseract/`. Vite: `globIgnores: ['models/**', 'tesseract/**']`.
- [ ] **Step 6:** Run `npm audit`; apply `npm audit fix` (never `--force`); re-run `npm test`. Record what remains and why in the README "Known issues".
- [ ] **Step 7:** README: plain `npm install` works; setup now includes vision assets; HTTPS note for phone cameras; "Choose photos" fallback.
- [ ] **Step 8:** Run `npm run vision-assets` twice. Expected: first run downloads ~5 MB MobileNet + ~3 MB traineddata; second run prints "already present".

### Task 2: Vision maths in `ml/src/vision/`

**Files:**
- Create: `ml/src/vision/constants.js`, `ml/src/vision/pillHead.js`, `ml/src/vision/extractor.js`, `ml/src/vision/index.js`
- Modify: `ml/src/index.js` (re-export `PILL` constants only)
- Test: `ml/test/vision.test.js`

**Interfaces:**
- Produces (from `@glucopal/ml/vision`):
  - `PILL = { EMBED_DIM: 512, MIN_SAMPLES: 10, MAX_SAMPLES: 40, CAPTURE_DEFAULT: 15, SIMILARITY_MIN: 0.80, CONFIDENCE_MIN: 0.70, INPUT_SIZE: 224, CUT_LAYER: 'conv_pw_13_relu' }`
  - `l2normalize(v: number[]) -> number[]`, `cosine(a, b) -> number` (inputs already normalised → dot product)
  - `trainPillHead(tf, samples: [{ medicineId, embeddings: number[][] }], { epochs = 40 } = {}) -> Promise<{ model: tf.LayersModel | null, classes: number[] }>`: dense softmax over classes, Adam 0.01, no hidden layer; `model` is null when fewer than 2 classes.
  - `classifyEmbedding(tf, head, samples, embedding) -> { status: 'untrained' | 'unknown' | 'unsure' | 'match', medicineId: number | null, confidence: number, similarity: number, ranked: [{ medicineId, prob }] }` following the Global Constraints rule; with one class, confidence = 1.
  - `holdoutAccuracy(tf, samples) -> Promise<{ accuracy: number, n: number }>`: per medicine, the last 20 % of photos (at least 1) are held out, head trained on the rest.
  - `loadExtractor(tf, modelUrl: string) -> Promise<tf.LayersModel>` (truncate at `PILL.CUT_LAYER`), and `embedPixels(tf, extractor, pixels: tf.Tensor3D /* HxWx3 int */) -> number[]` (resize to 224, scale to [-1, 1], forward, mean over H and W, `l2normalize`).

- [ ] **Step 1: Write failing tests** with synthetic data (three cluster centres in 512-d, 12 noisy samples each, seeded):
  - `trainPillHead` + `classifyEmbedding` → a fresh noisy point near centre B returns `{ status: 'match', medicineId: B }` with `confidence >= 0.7`.
  - A random point far from every centre → `status: 'unknown'` and `medicineId: null`.
  - A point exactly halfway between A and B (similarity above threshold) → `status: 'unsure'`.
  - One taught medicine → `model === null`, near point → `match` with `confidence === 1`; far point → `unknown`.
  - No samples → `untrained`.
  - `holdoutAccuracy` on the synthetic set → `accuracy === 1`, `n === 9` (3 per class).
  - `extractor` test (skipped with `it.skipIf` when `client/public/models/mobilenet_v1_0.50_224/model.json` is missing): load from disk via `tf.io.fromMemory` (same pattern as `ml/src/modelStore.js`), embed a 300×200 random image → length 512, norm ≈ 1.
- [ ] **Step 2:** Run `npm test -w ml -- vision`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the files. `extractor.js` must not import `node:*` so the browser can use it; Node tests pass a model URL-free loader by calling an exported `truncate(tf, model)` after loading with `tf.io.fromMemory`.
- [ ] **Step 4:** Run `npm test -w ml`. Expected: all pass.

### Task 3: Server API for pill samples

**Files:**
- Create: `server/src/pills/routes.js`
- Modify: `server/src/schema.sql`, `server/src/app.js`
- Test: `server/test/pills.test.js`

**Interfaces:**
- Consumes: `PILL` from `@glucopal/ml`.
- Produces:
  - Table `pill_samples (id INTEGER PRIMARY KEY, user_id → users ON DELETE CASCADE, medicine_id → medicines ON DELETE CASCADE, embedding_json TEXT NOT NULL, thumb TEXT, created_at TEXT DEFAULT now)`.
  - `PUT /api/medicines/:id/pill-samples { embeddings: number[][], thumbs?: string[] }` → 200 `{ medicineId, count }` (replaces the set).
  - `DELETE /api/medicines/:id/pill-samples` → 204.
  - `GET /api/pills/samples` → `[{ medicineId, name, strength, embeddings: number[][], thumbs: string[] }]` for this user's medicines whose prescription is active (not stopped, end date not passed).

- [ ] **Step 1: Write failing tests:**
  - PUT 12 embeddings of length 512 → 200 `{ count: 12 }`; GET returns them with the medicine name.
  - PUT again with 10 → GET has 10 (replaced, not appended).
  - 9 embeddings → 400 `fields.embeddings` "Take at least 10 photos"; 41 → 400 "At most 40 photos"; an embedding of length 511 or containing `null` → 400.
  - Insulin medicine → 400 "Insulin can't be scanned. Pill recognition is for tablets and capsules."
  - Another user's medicine → 404.
  - Thumb not starting with `data:image/jpeg;base64,` or longer than 20 000 chars → 400.
  - **Review focus 4:** after `DELETE /api/prescriptions/:id`, GET no longer lists that medicine.
  - DELETE → 204, then GET → `[]`.
- [ ] **Step 2:** Run `npm test -w server -- pills`. Expected: FAIL.
- [ ] **Step 3:** Implement with zod, store each embedding rounded to 5 decimals, mount `pillRoutes()` in `app.js` before the 404 handler.
- [ ] **Step 4:** Run `npm test -w server`. Expected: all pass.

### Task 4: Browser vision service

**Files:**
- Create: `client/src/vision/pills.js`
- Test: `client/src/vision/pills.test.js`

**Interfaces:**
- Consumes: `@glucopal/ml/vision`, `/models/mobilenet_v1_0.50_224/model.json`, Task 3 endpoints.
- Produces:
  - `getExtractor() -> Promise<{ tf, extractor }>` (dynamic `import('@tensorflow/tfjs')`, `setBackend('webgl')` falling back to `'cpu'`, loaded once).
  - `embedSource(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement) -> Promise<number[]>` (centre square crop → `tf.browser.fromPixels`).
  - `thumbOf(source) -> string` (96×96 JPEG data URL, quality 0.7).
  - `loadRecognizer() -> Promise<{ samples, classify(source) -> Promise<ClassifyResult> , accuracy() -> Promise<{accuracy, n}> }>` (fetches `/api/pills/samples`, trains the head once).
  - `readImageFile(file: File) -> Promise<HTMLImageElement>`.

- [ ] **Step 1: Write failing tests** with `vi.mock('@tensorflow/tfjs')`-free design: mock `./pills.js` internals only through `api` and a stub extractor injected by `__setTestExtractor({ tf, embed })`. Assert `loadRecognizer()` with two medicines' samples returns `classify` results routed through `classifyEmbedding` (stub embed returns a sample of medicine 2 → `medicineId: 2`), and with `[]` samples returns `status: 'untrained'`.
- [ ] **Step 2:** Run `npm test -w client -- pills`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep tfjs out of the main bundle (only dynamic imports).
- [ ] **Step 4:** Run `npm test -w client` and `npm run build -w client`. Expected: pass; build output shows tfjs in a separate chunk.

### Task 5: Teach pill photos (Medicines screen)

**Files:**
- Create: `client/src/components/PillTeacher.jsx`, `client/src/components/CameraView.jsx`
- Modify: `client/src/pages/Meds.jsx`, `client/src/theme.css`
- Test: `client/src/components/PillTeacher.test.jsx`

**Interfaces:**
- Consumes: Task 4 `embedSource`, `thumbOf`, `readImageFile`; `camera.open`, `cameraSupported` from `client/src/device/camera.js`; `PUT/DELETE /api/medicines/:id/pill-samples`; `GET /api/pills/samples` for counts.
- Produces: `CameraView({ onReady(videoEl), onError(message) })` (shows the live preview, stops the stream on unmount); `PillTeacher({ medicine, onClose, onSaved })`.

- [ ] **Step 1: Write failing tests** (mock `../vision/pills.js` and `../device/camera.js`):
  - Camera supported → "Take 15 photos" captures 15 frames (fake timers), shows "15 photos", Save sends PUT with 15 embeddings and 15 thumbs.
  - **Review focus 1:** `cameraSupported()` false (or `open` rejects with NotAllowedError) → text "Camera not available. Choose photos instead." and a file input; choosing 12 files embeds 12 and enables Save.
  - Fewer than 10 photos → Save disabled with "Take at least 10 photos".
  - Insulin medicines show no "Teach pill" button on Meds.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement. Meds tablet/capsule rows get "📷 Teach pill photos" / "📷 Pill photos: N · Retake" and a "Forget photos" link. Instructions copy: "Hold one pill in front of the camera on a plain background. Move it a little between photos." Capture interval 250 ms.
- [ ] **Step 4:** Run `npm test -w client`. Expected: pass.

### Task 6: Scan pill screen and dose confirmation

**Files:**
- Create: `client/src/pages/ScanPill.jsx`
- Test: `client/src/pages/ScanPill.test.jsx`
- Modify: `client/src/App.jsx` (route `/scan`), `client/src/main.jsx` (`scan: <ScanPill />`), `client/src/pages/Today.jsx` (header "📷 Scan pill" button), `client/src/components/TakeDoseSheet.jsx` ("📷 Scan pill to confirm" for tablet/capsule → `/scan?dose=ID`), `client/src/theme.css`

**Interfaces:**
- Consumes: Task 4 `loadRecognizer`, `readImageFile`; Task 5 `CameraView`; `GET /api/doses?date=`, `POST /api/doses/:id/respond`.
- Produces: route `/scan` (optional `?dose=ID`).

- [ ] **Step 1: Write failing tests** (mock recognizer `classify` results):
  - `match` Metformin 0.94 → overlay "Metformin · 94% sure"; button "Log Metformin as taken" answers today's open Metformin dose nearest to now with `{ action: 'taken', confirmedByScan: true }`, then shows "Logged. Confirmed by pill scan." 
  - `unsure` → "Not sure, try better light"; `unknown` → "This doesn't look like one of your medicines"; neither shows a log button (**review focus 2**).
  - `untrained` → "Teach GlucoPal your pills first" with a link to `/meds`.
  - **Review focus 3:** `/scan?dose=5` where dose 5 is Glimepiride and the match is Metformin → "This looks like Metformin, not Glimepiride." and no confirm button; when it matches → "Confirm Glimepiride taken".
  - Match with no open dose today → "No Metformin dose is waiting today."
  - Camera unavailable → "Choose a photo" file input classifies the chosen image (**review focus 1**).
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement: classify the live frame every 600 ms while visible; result must hold for 2 consecutive frames before showing "match"; show top-3 `ranked` as small bars ("what the model sees").
- [ ] **Step 4:** Run `npm test -w client`. Expected: pass.

### Task 7: Prescription OCR

**Files:**
- Create: `client/src/ocr/parsePrescription.js`, `client/src/ocr/ocr.js`, `client/src/ocr/fixtures/prescription.png` (generated once with a script in the scratchpad: a typed prescription with Dr. name, Metformin 500 mg 1-0-1, Glimepiride 1 mg OD before breakfast, Insulin glargine 18 units at bedtime, "for 30 days")
- Modify: `client/src/components/PrescriptionForm.jsx`, `client/src/pages/Meds.jsx`
- Test: `client/src/ocr/parsePrescription.test.js`, `client/src/ocr/ocr.node.test.js` (`// @vitest-environment node`, skipped when `client/public/tesseract/lang/eng.traineddata.gz` is missing), `client/src/components/PrescriptionForm.test.jsx`

**Interfaces:**
- Produces:
  - `parsePrescription(text: string, { today: 'YYYY-MM-DD' }) -> { doctorName?, startDate?, endDate?, items: [{ name, form, strength?, doseText?, insulinType?, units?, times: string[] }] }`
  - `readPrescription(file: File, onProgress?: (p: number) => void) -> Promise<{ text: string, confidence: number }>` (Tesseract worker with `workerPath: '/tesseract/worker.min.js'`, `corePath: '/tesseract/core'`, `langPath: '/tesseract/lang'`).
  - `PrescriptionForm` accepts a scan result and re-mounts with `initial` (Meds passes `key`).

- [ ] **Step 1: Write failing parser tests** (exact expectations):
  - `"Dr. Anjali Mehta"` → `doctorName: 'Dr. Anjali Mehta'`.
  - `"Tab. Metformin 500 mg 1-0-1 x 30 days"` → `{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] }`, `endDate = today + 29 days`.
  - `"Glimepiride 1mg OD before breakfast"` → `times: ['08:00']`, strength `'1 mg'`.
  - `"Sitagliptin 100 mg once daily"` → `['08:00']`; `"BD"`/`"twice daily"`/`"BID"` → `['08:00', '20:00']`; `"TDS"`/`"thrice daily"` → `['08:00', '14:00', '20:00']`; `"HS"`/`"at bedtime"`/`"at night"` → `['21:00']`; `"1-1-1"` → `['08:00', '14:00', '21:00']`; `"0-0-1"` → `['21:00']`; explicit `"9 pm"` → `['21:00']`.
  - `"Inj. Insulin glargine 18 units at bedtime"` → `{ form: 'insulin', insulinType: 'long', units: 18, times: ['21:00'] }`; `aspart|lispro|regular` → `rapid`.
  - Capsule (`"Cap."`) → `form: 'capsule'`, `doseText: '1 capsule'`.
  - Medicine names are matched case-insensitively against a dictionary of common diabetes drugs (metformin, glimepiride, gliclazide, glipizide, glibenclamide, sitagliptin, vildagliptin, linagliptin, teneligliptin, dapagliflozin, empagliflozin, canagliflozin, pioglitazone, acarbose, voglibose, insulin glargine/detemir/degludec/aspart/lispro/glulisine/regular/NPH) plus any line starting `Tab.`/`Cap.`/`Inj.`; OCR noise such as `Metf0rmin` (digit 0 for o) still matches.
  - Text with no medicine → `items: []`.
- [ ] **Step 2:** Run `npm test -w client -- ocr`. Expected: FAIL.
- [ ] **Step 3:** Implement the parser and `readPrescription`.
- [ ] **Step 4:** Node OCR test: `readPrescription` on the fixture (Node build of tesseract.js with local `langPath`) then `parsePrescription` → 3 items named Metformin, Glimepiride, Insulin glargine.
- [ ] **Step 5:** Form test: the enabled "📷 Scan prescription" button opens a file picker; a mocked scan with 2 items shows a notice "Found 2 medicines. Check every field before saving. Scanning can misread handwriting." and pre-fills names; **review focus 5:** a mocked scan with `items: []` keeps the typed doctor name and shows "Couldn't find any medicines in that photo. Fill the form by hand."
- [ ] **Step 6:** Run `npm test -w client`. Expected: pass.

### Task 8: NLM pill-photo sanity check and threshold calibration

**Files:**
- Create: `ml/scripts/pill-check.js`, `ml/src/vision/nlm.js`
- Modify: `package.json` (`"pill-check": "node ml/scripts/pill-check.js"`), `server/src/ai/routes.js` (`/api/ai/lab` adds `pillCheck` from `server/data/models/pill-check.json` when present), `data/raw/SOURCES.md` text in `ml/scripts/download-data.js` if it writes that file
- Test: `ml/test/nlm.test.js`

**Interfaces:**
- Produces: `parseNlmXml(xml: string) -> [{ file, name, ndc }]` (image file names grouped by product); `server/data/models/pill-check.json` = `{ createdAt, products: [{ name, photos }], accuracy, n, unknownRejected, unknownN, similarityMin, confidenceMin, source }`.

- [ ] **Step 1: Write failing test** for `parseNlmXml` on a 3-product XML fixture trimmed from `PillProjectDisc1/MedicosConsultantsExport_1.xml`.
- [ ] **Step 2:** Run it. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Script: fetch the disc-1 XML, pick 4 products with ≥ 6 JPG photos each under 1.5 MB, download them to `data/raw/nlm-pills/` (cached), decode with jpeg-js, embed with the Node extractor, run `holdoutAccuracy` on 3 products and use the 4th as the "unknown" set (fraction classified `unknown` or `unsure`). Write the JSON. If NLM is unreachable, print a warning and exit 0 (optional extra).
- [ ] **Step 4:** Run `npm run pill-check`. If `unknownRejected < 0.8` or `accuracy < 0.8`, adjust `SIMILARITY_MIN` in 0.05 steps within [0.7, 0.9] and re-run; record the chosen values and both numbers in the plan's execution notes.

### Task 9: k-means habit profiles

**Files:**
- Create: `ml/src/habits.js`
- Modify: `ml/src/index.js`, `server/src/ai/insights.js` (5th candidate insight `habit_profile`), `server/src/ai/routes.js` (`/api/ai/lab` adds `habits`)
- Test: `ml/test/habits.test.js`, `server/test/insights.test.js`

**Interfaces:**
- Produces: `dayRows(history) -> [{ date, x: [missRate, meanGlucose|null, stress, sleepHours, exerciseMin, isWeekend] }]`; `kmeans(X: number[][], k: number, { seed = 1, iters = 50 }) -> { centroids, labels }` (k-means++ init with `mulberry32`, z-scored inputs, missing glucose imputed with the column mean); `habitProfiles(history, { k = 3 }) -> { k, profiles: [{ name, days, share, missRate, means: { stress, sleepHours, exerciseMin, weekendShare, meanGlucose } }], insight: { title, body } | null }`; `null` when fewer than 14 days.

- [ ] **Step 1: Write failing tests:** two obvious synthetic clusters (8 "busy" days: stress 5, sleep 5, 50 % missed; 8 "calm" days: stress 1, sleep 8, 0 % missed) with `k = 2` → labels split exactly into those groups; same seed → same labels; profile names come from rules: highest stress & lowest sleep → "Busy, short-sleep days", highest exercise → "Active days", weekend share ≥ 0.6 → "Weekend days", otherwise "Routine days" (names unique; duplicates get " 2"); insight is produced only when the worst profile's miss rate ≥ 1.5 × overall and it has ≥ 4 days: title `On your "Busy, short-sleep days" you miss more doses`, body `33% missed on those days vs 12% overall.`; fewer than 14 days → `null`.
- [ ] **Step 2:** Run. Expected: FAIL. Implement. Run `npm test -w ml`. Expected: PASS.
- [ ] **Step 3:** Server: `buildInsights` appends the habit insight (tone `info`, id `habit_profile`) after the existing ones (still max 3); `/api/ai/lab` returns `habits: habitProfiles(history)`. Add a test to `server/test/insights.test.js` that a seeded-like history yields an `habit_profile` insight when the pattern exists. Run `npm test -w server`. Expected: PASS.

### Task 10: AI Lab sections for the new AI

**Files:**
- Create: `client/src/components/lab/PillSection.jsx`, `client/src/components/lab/HabitSection.jsx`
- Modify: `client/src/pages/AiLab.jsx`
- Test: `client/src/pages/AiLab.test.jsx`

**Interfaces:**
- Consumes: `lab.pillCheck`, `lab.habits`; Task 4 `loadRecognizer().accuracy()`.

- [ ] **Step 1: Write failing tests:** with `habits` → section "Habit profiles (k-means clustering)" lists each profile name with its share of days and miss rate; with `pillCheck` → "Checked on NLM pill photos: 92% correct on 12 photos, 83% of unknown pills rejected"; Pill section explains "Transfer learning: MobileNet learned to see from 1.2 million photos; GlucoPal only trains the last layer on your pills." and shows "Your pills: Metformin (15 photos), Glimepiride (15 photos) · held-out accuracy 100% on 6 photos" when samples exist, or "Teach your pills on the Medicines screen" when none; an OCR explainer card "Reading prescriptions (OCR)" is always shown.
- [ ] **Step 2:** Run. Expected: FAIL. Implement (sections render even when general models are missing). Run `npm test -w client`. Expected: PASS.

### Task 11: Whole-app verification

- [ ] **Step 1:** `npm test` (all workspaces). Expected: all pass.
- [ ] **Step 2:** `npm run demo`, then drive Edge with playwright-core (`channel: 'msedge'`, `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`): log in as Riya, teach Metformin and Glimepiride from two folders of generated pill images via "Choose photos", scan one of each via "Choose a photo" → correct matches; scan an unrelated image → "doesn't look like one of your medicines"; open Add prescription → scan the OCR fixture → 3 medicines pre-filled; AI Lab shows the pill, OCR and habit sections. Expected: every check passes; screenshots saved to `docs/screenshots/plan3/`.
- [ ] **Step 3:** Stop the servers.
