# GlucoPal Plan 2 of 4: Prediction AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the AI: a missed-dose predictor and a glucose low/normal/high predictor, pre-trained on external + simulated data, personalised per user, with safety rules, plain-language insights, feedback, adaptive questions, risk-based reminders and an AI Lab screen that explains every fundamental with real metrics.

**Architecture:** All ML code lives in `ml/` as pure functions over a shared *History* object, so it is tested without the server. TensorFlow.js runs in Node (`@tensorflow/tfjs-node` if it installs, else pure `@tensorflow/tfjs`). `npm run pretrain` builds *general* models and a report; the server personalises them per user (fine-tuning), serves predictions, stores them with outcomes and feedback, and retrains nightly or on demand. The client shows predictions on Today and everything else on AI Lab.

**Tech Stack:** @tensorflow/tfjs (+ optional @tensorflow/tfjs-node), adm-zip (dataset unzip), existing Express/SQLite/React/Recharts.

**Spec:** `docs/superpowers/specs/2026-11-24-glucopal-design.md` (sections 8, 9.7–9.8, 11, 12a–12c). Plan 1 (core app) is merged on branch `plan-1-core-app`.

## Global Constraints

- No external AI APIs; nothing at demo time needs the internet. Datasets are downloaded once by `npm run data`.
- Glucose classes: `low` < 70 mg/dL, `normal` 70–180, `high` > 180. Horizon: "your next reading, within 6 hours".
- Missed = dose status `skipped` or `unconfirmed`. `pending`/`snoozed` doses are never training labels.
- Splits are **chronological** (train = oldest 70 %, validation = next 15 %, test = newest 15 %); no shuffling across the split.
- Every prediction shown to a user carries `source: 'model' | 'rule'` and at least one plain-language reason. Copy only warns or reminds, never gives treatment advice. Allowed: "Check your glucose", "Don't forget tonight's dose". Not allowed: anything about dose amounts, insulin units or what to eat.
- Personal model only after **14 days** of the user's own labelled history; before that the general model is used and the UI says "Learning your routine (day N of 14)".
- Models must train in under 60 s on a laptop with pure tfjs (keep layers ≤ 32 units, epochs ≤ 40 general, ≤ 15 fine-tune).
- Thresholds: dose miss risk `high` ≥ 0.5, `medium` ≥ 0.25; risk-based reminder lead 15 min when `high`.

## Review Focus

1. **A brand-new user with no history** (no doses, readings or check-ins): predictions endpoint returns general-model output or an empty list with `coldStart: true`, never a 500. Test in Task 8.
2. **Feature leakage**: a dose's features must use only data available before that dose's scheduled time (check-ins dated before the dose's local date, or the same date only when the dose is at/after 12:00; micro answers asked before the dose). Test in Task 3.
3. **Class imbalance** (lows are rare): low-class recall must be reported and class weights applied; a model predicting "normal" for everything must not look good in AI Lab (show per-class recall). Test in Task 5.
4. **Model files missing or corrupt** (pretrain never run): server starts, predictions fall back to rules + `modelMissing: true`, AI Lab shows "Run `npm run pretrain`". Test in Task 8.
5. **Retrain while a retrain is running** (double click, nightly overlap): second call returns 409 / is skipped. Test in Task 10.

---

### Task 1: TensorFlow loader, model storage and metrics

**Files:**
- Create: `ml/src/tf.js`, `ml/src/modelStore.js`, `ml/src/metrics.js`
- Modify: `ml/package.json` (deps `@tensorflow/tfjs`; optionalDependencies `@tensorflow/tfjs-node`), `ml/src/index.js` (re-export)
- Test: `ml/test/metrics.test.js`, `ml/test/modelStore.test.js`

**Interfaces:**
- Produces: `getTf() -> Promise<tf>` (cached; tries `@tensorflow/tfjs-node`, falls back to `@tensorflow/tfjs`; exposes `getTfBackendName() -> string`).
- Produces: `saveModel(model, dir, meta)` writes `dir/model.json`, `dir/weights.bin`, `dir/meta.json` using `tf.io.withSaveHandler` (works on both backends); `loadModel(dir) -> { model, meta } | null` (null when missing or unreadable, never throws).
- Produces in `metrics.js`: `confusionMatrix(yTrue: number[], yPred: number[], k) -> number[][]`, `perClass(cm) -> [{ precision, recall, f1, support }]`, `accuracy(cm)`, `rocAuc(yTrue01: number[], scores: number[]) -> number`, `macroF1(cm)`.

- [ ] **Step 1: Write failing tests**: `confusionMatrix([0,1,2,2],[0,2,2,1],3)` → `[[1,0,0],[0,0,1],[0,1,1]]`; `perClass` of that gives class 2 precision 0.5, recall 0.5; `rocAuc([0,0,1,1],[0.1,0.4,0.35,0.8])` = 0.75; a perfect ranking gives 1; save→load round-trip of a 1-layer model returns identical predictions and `meta`; `loadModel` on an empty dir and on a dir with corrupt `model.json` returns `null`.
- [ ] **Step 2:** `npm test -w ml`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(ml): tf loader, model store, metrics`.

### Task 2: External datasets

**Files:**
- Create: `ml/src/data/uci.js`, `ml/src/data/pima.js`, `ml/scripts/download-data.js`, `ml/test/fixtures/uci-data-01.txt` (≈ 40 lines in UCI format incl. 2 malformed lines), `ml/test/fixtures/pima-sample.csv` (20 rows)
- Modify: root `package.json` script `"data": "node ml/scripts/download-data.js"`
- Test: `ml/test/datasets.test.js`

**Interfaces:**
- Produces: `parseUci(text, { patientId }) -> History` (see Task 3 for the shape). UCI line = `MM-DD-YYYY\tHH:MM\tcode\tvalue`. Codes: 33 → rapid insulin dose (`taken`); 34, 35 → long insulin dose (`taken`); 48, 57–64 → glucose reading (contexts: 58 `fasting`, 59/61/63 `after_meal`, 60/62/64 `before_meal`, 48/57 `other`); 65 → hypo symptom (check-in `shaky: true` that day); 66–68 meals (`carbs_level` medium/high/low); 69–71 exercise (`exercise_minutes` 30/60/10). Malformed lines and glucose values outside 20–600 are skipped. Timezone `UTC`, `diabetesType: 'type1'`.
- Produces: `loadUciDir(dir) -> History[]` (all `data-NN` files; `[]` if dir missing).
- Produces: `parsePima(csvText) -> { X: number[][], y: number[], featureNames: string[] }` (8 standard columns, outcome last; header optional).
- `download-data.js`: downloads `https://archive.ics.uci.edu/static/public/34/diabetes.zip` → extracts with adm-zip into `data/raw/uci-diabetes/` (if the zip holds a nested archive it cannot open, it prints manual steps and exits 0), and Pima from `https://raw.githubusercontent.com/jbrownlee/Datasets/master/pima-indians-diabetes.data.csv` → `data/raw/pima.csv`. Writes `data/raw/SOURCES.md` with citations (UCI: Kahn, M., CC BY 4.0; Pima: NIDDK via UCI). Re-running skips files that exist.

- [ ] **Step 1: Write failing tests**: fixture parses to the expected count of doses/readings; a code-58 line becomes a `fasting` reading with the right UTC time; malformed lines are skipped; code 65 sets `shaky` on that date; `parsePima` returns 8 features and 0/1 labels for both header/no-header input.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement parsers and the script (`npm i -w ml adm-zip`).
- [ ] **Step 4:** Run, expect PASS. Run `npm run data`; record in the ledger which sources downloaded in this environment.
- [ ] **Step 5:** Commit `feat(ml): UCI and Pima dataset loaders`.

### Task 3: History, features and chronological split

**Files:**
- Create: `ml/src/history.js`, `ml/src/features/missed.js`, `ml/src/features/glucose.js`, `ml/src/split.js`, `ml/src/normalize.js`
- Test: `ml/test/features.test.js`

**Interfaces:**
- **History** (shared everywhere): `{ user: { diabetesType, timezone }, medicines: [{ id, name, form, insulinType, units, times }], doses: [{ id, medicineId, scheduledAt, status, respondedAt }], checkins: [{ date, answers }], glucose: [{ measuredAt, mgDl, context }], micro: [{ questionId, answer, askedAt }] }` — all times UTC ISO, sorted ascending.
- Produces: `simToHistory(sim, { medicines, diabetesType, timezone }) -> History` (gives medicines ids 1..n).
- Produces: `MISSED_FEATURES` = `['hour_sin','hour_cos','is_evening','is_weekend','misses_3d','misses_7d','slot_miss_rate_14d','late_rate_7d','prev_dose_missed','streak_taken','stress','sleep_hours','mood','busy_day','is_insulin']` and `missedDoseRows(history, { asOf? }) -> { X, y, meta: [{ doseId, scheduledAt }] }` (labelled doses only) plus `missedDoseFeatures(history, dose) -> number[]` (same order; used for live prediction of pending doses). Weekend = Fri/Sat local. Unknown check-in values use defaults stress 2.5, sleep 7, mood 3, busy_day 0.
- Produces: `GLUCOSE_FEATURES` = `['last_mgdl','mean_last3','delta_last','hours_since_last','hour_sin','hour_cos','missed_dose_6h','doses_taken_6h','rapid_units_4h','sulfonylurea_8h','carbs_level','skipped_meal','exercise_minutes','shaky','dizzy','thirst','frequent_urination','is_type1']`, `SEQ_LEN = 6`, `glucoseRows(history) -> { X, seq, y, meta }` where sample i predicts the class of reading i from data strictly before reading i's predecessor time `t = reading[i-1].measuredAt` (skip if gap > 6 h or fewer than 3 prior readings); `seq` is `[SEQ_LEN][7]` = `[mgdl/400, hoursAgo/24, ...context one-hot(5)]`, left-padded with zeros; `glucoseFeatures(history, atISO) -> { x, seq }` for live prediction. `sulfonylurea` = medicine name matches `/glimepiride|glipizide|gliclazide|glibenclamide/i`.
- Produces: `chronoSplit(n, { train: 0.7, val: 0.15 }) -> { train: [i…], val: [i…], test: [i…] }` (index ranges, rows assumed time-ordered).
- Produces: `fitNormalizer(X) -> { mean, std }`, `applyNormalizer(norm, X)` (std 0 → 1).

- [ ] **Step 1: Write failing tests** on a hand-built History:
  - Friday 21:00 dose → `is_weekend 1`, `is_evening 1`; `misses_7d` counts only doses scheduled before it.
  - **Leakage:** a check-in dated the same day with `stress: 5` is used for a 21:00 dose but not for an 08:00 dose (08:00 uses the previous day's check-in); a micro answer `busy_day: true` asked at 10:00 affects the 21:00 dose but not the 08:00 dose.
  - `glucoseRows` label for a 60 mg/dL next reading is `0` (low), 250 → `2`; a sample's `missed_dose_6h` is 1 when a dose 3 h before `t` was skipped; no sample uses the reading it predicts.
  - `chronoSplit(100)` → 70/15/15, all train indices < all val < all test.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(ml): history features and chronological split`.

### Task 4: Missed-dose models

**Files:**
- Create: `ml/src/models/missed.js`, `ml/src/importance.js`
- Test: `ml/test/missed.test.js`

**Interfaces:**
- Produces: `buildMissedModel(tf, { kind: 'logistic' | 'mlp', nFeatures }) -> tf.LayersModel` (logistic = Dense(1, sigmoid); mlp = Dense(16, relu) → Dropout(0.2) → Dense(1, sigmoid)), Adam lr 0.01, binary cross-entropy.
- Produces: `trainMissed(tf, { X, y }, { kind, epochs = 40, norm?, initialModel?, lr? }) -> { model, norm, history: { loss: [], valLoss: [] }, metrics: { test: { auc, accuracy, perClass, cm }, baselineRate } }` using `chronoSplit`, class weight `{0: 1, 1: (neg/pos)}` capped at 5, early stop on val loss (patience 5).
- Produces: `predictProba(tf, model, norm, X) -> number[]`.
- Produces: `permutationImportance(scoreFn, X, y, featureNames, { repeats = 3, seed }) -> [{ feature, drop }]` sorted by drop (score = AUC).

- [ ] **Step 1: Write failing tests** on simulator data (`simulatePatient` ×3 patients, 90 days, weekend/evening boosts): logistic and mlp both reach test AUC > 0.65 and beat the constant baseline; MLP loss curve is recorded per epoch; permutation importance ranks `is_evening` or `is_weekend` in the top 3; on fully random labels AUC is within 0.5 ± 0.15 (sanity).
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS (each test < 30 s).
- [ ] **Step 5:** Commit `feat(ml): missed-dose models and feature importance`.

### Task 5: Glucose models (dense vs LSTM)

**Files:**
- Create: `ml/src/models/glucose.js`
- Test: `ml/test/glucose-model.test.js`

**Interfaces:**
- Produces: `buildGlucoseModel(tf, { kind: 'dense' | 'lstm', nFeatures })`: dense = Dense(32, relu) → Dropout(0.2) → Dense(16, relu) → Dense(3, softmax) on `X`; lstm = two inputs (`seq [6,7]` → LSTM(16); `X` → Dense(16, relu)) → concatenate → Dense(16, relu) → Dense(3, softmax). Adam lr 0.005, categorical cross-entropy.
- Produces: `trainGlucose(tf, rows, { kind, epochs = 40, norm?, initialModel?, lr? }) -> { model, norm, history, metrics: { test: { accuracy, macroF1, perClass, cm }, majorityBaseline } }` with class weights `n / (3 · count_c)` capped at 8.
- Produces: `predictGlucose(tf, model, norm, kind, { X, seq }) -> [{ low, normal, high }]`.

- [ ] **Step 1: Write failing tests** on a type 1 + type 2 simulator cohort (6 patients, 60 days): both kinds beat the majority-class baseline on macro-F1; low-class recall is reported (a number, possibly 0 if no lows in test); with class weights low recall ≥ recall without them on the same seed; probabilities sum to 1.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(ml): glucose dense and LSTM models`.

### Task 6: Personalisation

**Files:**
- Create: `ml/src/personalize.js`
- Test: `ml/test/personalize.test.js`

**Interfaces:**
- Produces: `PERSONAL_MIN_DAYS = 14`, `labelledDays(history) -> number`.
- Produces: `personalize(tf, { general: { missed, glucose }, history }) -> { coldStart: boolean, daysOfData, missed?: { model, norm, metrics: { general, personal } }, glucose?: {…same} }`: clones general weights, fine-tunes on the user's chronological train split (lr = general lr / 5, ≤ 15 epochs, keeps the **general** normalizer so features stay comparable), evaluates **both** general and personal on the user's test split. If the personal model is worse on the test split it keeps general and sets `chosen: 'general'`, else `'personal'`.

- [ ] **Step 1: Write failing tests**: general model trained on patients with *weekend* misses; user who misses mainly on *Mondays*: personal AUC > general AUC on the user's test split and `chosen: 'personal'`; user with 5 days of data → `coldStart: true`, no training; user whose personal model is worse → `chosen: 'general'`.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(ml): per-user fine-tuning`.

### Task 7: Pre-training pipeline and AI Lab report

**Files:**
- Create: `ml/scripts/pretrain.js`, `ml/src/pretrain.js`, `ml/src/cohort.js`
- Modify: root `package.json` script `"pretrain": "node ml/scripts/pretrain.js"`
- Test: `ml/test/pretrain.test.js`

**Interfaces:**
- Produces: `virtualCohort({ n = 40, days = 90, seed }) -> History[]` (mixed type 1/2, random habits within documented ranges, both medicine sets from the seed demo users plus variants).
- Produces: `runPretrain({ outDir, rawDir, cohortSize = 40, days = 90, quick = false }) -> report` that:
  1. loads UCI (if present) + cohort;
  2. trains missed-dose `logistic` and `mlp` on the cohort (UCI has no misses) and keeps the better on val AUC;
  3. trains glucose `dense` and `lstm` on cohort + UCI and keeps the better on val macro-F1;
  4. trains a Pima **warm-up** logistic regression (if `pima.csv` present) → accuracy/AUC + learned weights per feature;
  5. writes models to `outDir/general/{missed,glucose}/` and `outDir/report.json`.
- **report.json** (consumed by Task 9 and Task 13): `{ createdAt, backend, datasets: [{ name, kind: 'external'|'simulated', rows, patients, used: boolean, citation }], missed: { chosen, candidates: { logistic: {auc, accuracy, cm, history}, mlp: {...} }, importance: [{feature, drop}], features: MISSED_FEATURES }, glucose: { chosen, candidates: { dense: {macroF1, accuracy, perClass, cm, history}, lstm: {...} }, majorityBaseline, features: GLUCOSE_FEATURES }, pima: null | { auc, accuracy, weights: [{feature, weight}] } }`.

- [ ] **Step 1: Write failing test**: `runPretrain({ outDir: tmp, rawDir: fixturesDir, cohortSize: 4, days: 40, quick: true })` writes both models and a report whose shape matches the above, `datasets` lists UCI fixture as `used: true`, and `loadModel` loads both.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement; `pretrain.js` CLI writes to `server/data/models` and prints a short summary table.
- [ ] **Step 4:** Run tests, expect PASS. Then `npm run pretrain` (full size) and note the time and chosen models in the ledger; must finish < 5 min.
- [ ] **Step 5:** Commit `feat(ml): pretraining pipeline and lab report` (model files are git-ignored; `server/data/` already is).

### Task 8: Server AI service, safety rules, predictions API

**Files:**
- Create: `server/src/ai/history.js`, `server/src/ai/models.js`, `server/src/ai/rules.js`, `server/src/ai/service.js`, `server/src/ai/routes.js`
- Modify: `server/src/schema.sql` + `db.js` migrate (table `predictions`), `server/src/app.js`
- Test: `server/test/ai.test.js`, `server/test/rules.test.js`

**Interfaces:**
- Table `predictions(id, user_id, kind CHECK IN ('dose','glucose'), dose_id NULL, made_at, horizon_end, prob_json, label, source, reasons_json, outcome NULL, feedback NULL CHECK IN (NULL,'happened','did_not_happen'))`.
- Produces: `loadHistory(db, userId) -> History` (same shape as ml).
- Produces: `ModelRegistry({ dir })` with `general() -> { missed, glucose } | null` and `forUser(userId) -> { missed, glucose, chosen, coldStart }` (cached; falls back to general; null-safe when files missing).
- Produces: `applySafetyRules(ctx) -> [{ kind: 'glucose', label: 'low'|'high', reason }]`: rules (exact): latest reading < 70 within 2 h → low "Your last reading was low"; today's check-in or micro `shaky`/`symptom_now = 'shaky'` AND (`skipped_meal` true OR `meals_count` < 2) AND insulin/sulfonylurea taken in last 8 h → low "You feel shaky and skipped a meal after your medicine"; `thirst` AND `frequent_urination` AND a missed dose in last 12 h → high "Thirst and a missed dose often come before a high".
- Produces: `predictForUser(db, registry, userId, now) -> { coldStart, daysOfData, modelMissing, doses: [{ doseId, prob, level: 'low'|'medium'|'high', reasons: string[], predictionId }], glucose: { probs, label, source, reasons, predictionId } | null }`. Model output and rules combine: a rule label overrides the model label (source `'rule'`, model probs still returned). Reasons for model output come from the top-2 contributing features by `value × importance` mapped through `REASON_TEXT` (e.g. `is_evening` → "Evening doses are the ones you miss most", `prev_dose_missed` → "You missed your last dose", `busy_day` → "You said today is busy"). Each call upserts one `predictions` row per pending dose today and one glucose row per hour.
- Produces: `GET /api/ai/predictions` → the object above.

- [ ] **Step 1: Write failing tests**: rules: each of the three rules fires on its fixture and not on a near-miss fixture. API: for the seeded Riya (seed + pretrain in `quick` mode into a temp models dir) the response has one entry per pending dose today with `level` and ≥1 reason; a brand-new user gets `coldStart: true` and HTTP 200; with an empty models dir → `modelMissing: true`, still 200, glucose from rules or null; calling twice in the same hour does not duplicate glucose rows.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): predictions, safety rules`.

### Task 9: Insights, outcomes and feedback

**Files:**
- Create: `server/src/ai/insights.js`, `server/src/ai/outcomes.js`
- Modify: `server/src/ai/routes.js`, `server/src/ai/service.js`
- Test: `server/test/insights.test.js`

**Interfaces:**
- Produces: `buildInsights(history, prediction) -> [{ id, title, body, tone: 'warn'|'info'|'good' }]` (max 3), from history stats and predictions. Templates (exact copy, numbers filled):
  - slot pattern: "You miss your {slot} dose more on {weekday}s" / body "{rateDay}% missed on {weekday}s vs {rateAll}% overall in the last 8 weeks." (fires when weekday-slot rate ≥ 2× overall and ≥ 3 misses)
  - streak (good): "{n} days in a row on track" (n ≥ 3)
  - high-risk dose: "Tonight's {name} may be easy to miss" / body = top reason.
  - skip reason: "'{reason}' is your most common reason for skipping" (≥ 3 skips).
- Produces: `resolveOutcomes(db, now)`: dose predictions get `outcome = 'missed'|'taken'` when the dose is answered or unconfirmed; glucose predictions get the class of the first reading in `(made_at, horizon_end]`, or stay null.
- Produces: `POST /api/predictions/:id/feedback { happened: boolean }` (404 for other users); `GET /api/ai/insights` → insights. Feedback is used as the label in personal training for glucose predictions with no reading (weight 1), shown in AI Lab as "Your ratings: X of Y correct".

- [ ] **Step 1: Write failing tests**: Riya-like history (Friday-evening misses) → slot insight title "You miss your evening dose more on Fridays"; a 4-day taken streak → good insight; `resolveOutcomes` sets glucose outcome from the next reading only if inside horizon; feedback on another user's prediction → 404.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): insights, outcomes, feedback`.

### Task 10: Retraining, risk-based reminders, demo seeding

**Files:**
- Create: `server/src/ai/retrain.js`
- Modify: `server/src/ai/routes.js`, `server/src/reminders/scheduler.js` (`getLeadMinutes`), `server/src/seed.js`, `server/scripts/seed.js`
- Test: `server/test/retrain.test.js`

**Interfaces:**
- Produces: `retrainUser(db, registry, userId) -> { coldStart, chosen, metrics }` (runs `personalize`, saves to `models/user-<id>/`, writes `models/user-<id>/report.json` with general-vs-personal metrics and the user's feedback accuracy). A per-user in-memory lock: a second call while running throws HttpError 409 "Already retraining".
- Produces: `POST /api/ai/retrain` (409 while running), nightly retrain at local 03:00 in the scheduler tick for users with new labelled data since the last run.
- Changes: `getLeadMinutes(dose)` returns 15 when the latest stored dose prediction for it is `high`, else 0 (signature unchanged).
- Seed: after inserting history, `seed` sets a realistic *demo day* for Riya (last night's 21:00 Metformin `skipped` reason `busy`; today's check-in stress 4, sleep 5.5) and runs `retrainUser` for both demo users when general models exist (prints a hint to run `npm run pretrain` otherwise). Root script `"setup": "npm run data && npm run pretrain && npm run seed"`.

- [ ] **Step 1: Write failing tests**: retrain twice concurrently → second 409; after retrain `forUser` returns `chosen` and the user report exists; `getLeadMinutes` is 15 for a dose whose stored prediction level is `high`; after seed + retrain, Riya's 21:00 dose today has `level` `medium` or `high`.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): retraining, risk-based reminders, demo day`.

### Task 11: Adaptive questions (active learning)

**Files:**
- Modify: `server/src/questions/bank.js` (`pickMicroQuestion`), `server/src/checkins/routes.js`
- Test: `server/test/active-learning.test.js`

**Interfaces:**
- Each micro question gets `informs: 'dose' | 'glucose'` and the feature it fills (`busy_day`, `current_stress` → `stress`, `skipped_meal`, `after_meal_carbs` → `carbs_level`, `symptom_now` → `shaky`, `activity_now` → `exercise_minutes`).
- `pickMicroQuestion(db, userId, now, rng, { predictions } = {})` (same signature + optional context): uncertainty = `1 − 2·|p − 0.5|` for the next pending dose, normalised entropy of glucose probs; ask a question for the **more uncertain** model, preferring ones not answered today; still capped at 3/day; returns `{ ...question, why }` where `why` = "Asked because GlucoPal isn't sure about your next dose" / "…about your glucose later today". Without predictions it falls back to the random pick.
- `GET /api/questions/micro` passes the user's latest predictions.

- [ ] **Step 1: Write failing tests**: dose prob 0.5 + confident glucose → a dose question with dose `why`; glucose probs uniform + dose prob 0.05 → glucose question; cap of 3 still holds.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): active-learning question picker`.

### Task 12: Today screen insights and risk badges

**Files:**
- Create: `client/src/components/InsightCards.jsx`, `client/src/components/RiskBadge.jsx`, `client/src/components/GlucoseRiskCard.jsx`
- Modify: `client/src/pages/Today.jsx` (replace `InsightSlot`), `client/src/components/DoseCard.jsx`, `client/src/components/MicroQuestion.jsx` (show `why`)
- Test: `client/src/components/InsightCards.test.jsx`

**Interfaces:**
- Consumes: `GET /api/ai/predictions`, `GET /api/ai/insights`, `POST /api/predictions/:id/feedback`.
- Today shows: a **glucose risk card** (label, three-bar probability meter, reasons, "Rule" or "AI model" tag, "Did this happen? Yes / No" once the horizon passed), **insight cards** (max 3), a `RiskBadge` on each pending dose ("Higher risk of missing" for `high`, "Some risk" for `medium`, nothing for `low`), and a cold-start banner "Learning your routine (day N of 14)".

- [ ] **Step 1: Write failing tests**: renders insights titles; risk badge text for a `high` dose; glucose card shows "Rule" tag when `source: 'rule'`; tapping "No" posts `{ happened: false }` to the prediction's feedback URL; cold-start banner shows day count.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(client): predictions and insights on Today`.

### Task 13: AI Lab screen

**Files:**
- Create: `client/src/pages/AiLab.jsx`, `client/src/components/lab/{DatasetCards,TrainingCurve,ConfusionMatrix,MetricTable,CompareBars,ImportanceBars,Explainer}.jsx`
- Modify: `server/src/ai/routes.js` (`GET /api/ai/lab` → `{ general: report.json, personal: user report | null, coldStart, daysOfData, backend }`), `client/src/main.jsx` (route), `client/src/theme.css`
- Test: `client/src/pages/AiLab.test.jsx`, `server/test/ai-lab.test.js`

**Interfaces:**
- AI Lab sections, in order, each with a two-sentence `Explainer` ("What's happening here" for a presenter):
  1. **Data**: dataset cards (external vs simulated, rows, patients, citation).
  2. **Missed-dose model**: logistic vs MLP AUC, training curve (loss vs val loss = overfitting slide), confusion matrix, feature importance bars.
  3. **Glucose model**: dense vs LSTM macro-F1, per-class recall table (low recall highlighted), confusion matrix, majority baseline line.
  4. **Personalisation**: general vs personal bars on *your* data, `chosen` model, feedback accuracy.
  5. **Warm-up: Pima logistic regression** (if present): learned weights bar chart.
  6. **Retrain now** button (shows 409 message "Already retraining").
- Missing report → card "Run `npm run pretrain` to train the models".

- [ ] **Step 1: Write failing tests**: server returns 200 with `general: null` when no report; client renders section headings from a fixture report, highlights low-class recall, shows the pretrain hint when `general` is null, and "Retrain now" posts to `/api/ai/retrain`.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS. Then `npm run setup && npm run demo`, log in as Riya, screenshot Today and AI Lab (375 px and desktop) into `docs/screenshots/plan2/`.
- [ ] **Step 5:** Commit `feat(client): AI Lab`.
