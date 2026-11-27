# GlucoPal Plan 1 of 4: Core App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Roadmap (the spec is split into four plans, each producing working software):**
1. **Core app** (this plan): accounts, prescriptions → dose schedule, reminders, "Did you take it?", check-ins, glucose log, history, simulator + seeded demo users, mobile-first PWA.
2. **Prediction AI**: dataset scripts (UCI Diabetes, Pima), feature builders, missed-dose model, glucose model (dense vs LSTM), personalisation, safety rules, insights, feedback loop, adaptive questions, AI Lab.
3. **Vision AI**: pill recogniser (MobileNet transfer learning), prescription OCR (Tesseract.js).
4. **Presentation**: screenshots + 12–15 slide .pptx deck.

**Goal:** A polished, working diabetes habit-tracking web app where a user enters their prescription, gets dose reminders, answers "Did you take it?" and daily check-ins, and sees their history, with two seeded demo users.

**Architecture:** npm workspaces monorepo. `server/` is Express + SQLite (`better-sqlite3`), JWT auth, a minute-tick reminder scheduler sending Web Push. `client/` is React + Vite, mobile-first, installable PWA. `ml/` holds the patient simulator now and the models in Plan 2.

**Tech Stack:** Node 20+, Express 4, better-sqlite3, bcryptjs, jsonwebtoken, luxon, web-push, zod; React 18, Vite 5, React Router 6, Recharts, vite-plugin-pwa; Vitest, Supertest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-24-glucopal-design.md`

## Global Constraints

- JavaScript only (ES modules). Backend Node + Express; frontend React + Vite.
- No external AI APIs and no third-party services; the demo must run with no internet after `npm install`.
- Not a medical device: the app never recommends a dose. Footer on every screen: "GlucoPal is a study project, not medical advice. Always follow your doctor."
- Supports type 1 and type 2: medicine `form` is one of `tablet`, `capsule`, `insulin`; insulin items carry `insulinType` (`rapid` | `long`) and `units`.
- Glucose stored in mg/dL. Low < 70, high > 180.
- Dose response statuses: `taken`, `taken_late`, `skipped`, `snoozed`, `unconfirmed`, `pending`. Late = responded taken > 60 min after scheduled. Snooze = 15 min. Unconfirmed = no answer 60 min after scheduled (a follow-up reminder fires at +30 min).
- Skip reasons: `forgot`, `felt_fine`, `side_effects`, `ran_out`, `busy`, `other`.
- Micro-questions capped at 3 per user per day.
- Mobile-first; all device access in `client/src/device/*` wrappers (camera, notifications) so it can later be wrapped with Capacitor for Android.
- Demo users: `riya@demo.app` (type 2, Metformin 500 mg 08:00 & 21:00, Glimepiride 1 mg 08:00) and `arjun@demo.app` (type 1, insulin long 22:00 18 u, rapid 08:00/13:00/20:00 6 u), password `demo1234`, 60 days of history.

## Review Focus

1. **Time zones.** Dose times are local wall-clock times in the user's IANA zone (`users.timezone`), and schedules must stay correct across midnight and DST changes. Test in Task 4.
2. **Answering a dose twice** (double tap, or answering after it was auto-marked unconfirmed). The latest answer wins only if it isn't `pending`/`unconfirmed` → `taken*`/`skipped` transitions; a final answer can't be changed back to `pending`. Test in Task 5.
3. **Bad prescription input**: end date before start, duplicate times, empty items, insulin without units. Expect 400 with a field message. Test in Task 4.
4. **Notifications denied or unsupported.** The app still shows a due-dose banner from `GET /api/doses/due`. Test in Task 7 (server) and Task 10 (banner).
5. **Implausible glucose** (e.g. 0, 2000, or mmol/L values like 6.2 typed by mistake). Accept 20–600 mg/dL only; the form offers a mmol/L toggle that converts ×18. Test in Task 6.

---

### Task 1: Monorepo scaffold and health endpoint

**Files:**
- Create: `package.json` (workspaces `server`, `client`, `ml`; scripts `dev`, `test`, `seed`), `.gitignore`, `README.md`
- Create: `server/package.json`, `server/src/app.js`, `server/src/index.js`
- Test: `server/test/health.test.js`

**Interfaces:**
- Produces: `createApp({ db }) -> express.Application` in `server/src/app.js`; `index.js` opens DB at `process.env.DB_PATH || 'data/glucopal.db'` and listens on `PORT || 4000`.

- [ ] **Step 1:** `git init`, write root and server `package.json`s; install express, vitest, supertest.
- [ ] **Step 2: Write the failing test** `health.test.js`: `GET /api/health` → 200 `{ ok: true }`.
- [ ] **Step 3:** Run `npm test -w server`. Expected: FAIL (createApp missing).
- [ ] **Step 4:** Implement `createApp` with JSON body parsing, `/api/health`, and a JSON error handler `{ error: string, fields?: object }`.
- [ ] **Step 5:** Run `npm test -w server`. Expected: PASS.
- [ ] **Step 6:** Commit `chore: scaffold monorepo and server health endpoint`.

### Task 2: Database schema

**Files:**
- Create: `server/src/db.js`, `server/src/schema.sql`
- Test: `server/test/db.test.js`

**Interfaces:**
- Produces: `openDb(path: string | ':memory:') -> Database` (runs `schema.sql`, enables foreign keys and WAL).
- Tables (exact names/columns later tasks use):
  - `users(id, email UNIQUE, password_hash, name, diabetes_type CHECK IN ('type1','type2'), timezone, created_at)`
  - `prescriptions(id, user_id, doctor_name, issued_on, start_date, end_date, created_at)`
  - `medicines(id, prescription_id, user_id, name, form, strength, dose_text, insulin_type, units, times_json)`
  - `doses(id, medicine_id, user_id, scheduled_at, status DEFAULT 'pending', responded_at, skip_reason, confirmed_by_scan INTEGER DEFAULT 0, snoozed_until, reminder_sent INTEGER DEFAULT 0, followup_sent INTEGER DEFAULT 0, UNIQUE(medicine_id, scheduled_at))`
  - `checkins(id, user_id, date, answers_json, created_at, UNIQUE(user_id, date))`
  - `glucose_readings(id, user_id, measured_at, mg_dl, context)` (context: `fasting`|`before_meal`|`after_meal`|`bedtime`|`other`)
  - `micro_answers(id, user_id, question_id, answer_json, asked_at)`
  - `push_subscriptions(id, user_id, endpoint UNIQUE, keys_json)`

- [ ] **Step 1: Write the failing test**: `openDb(':memory:')` creates all 8 tables (query `sqlite_master`); inserting a `users` row with `diabetes_type='type3'` throws.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement `schema.sql` + `openDb`.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): sqlite schema`.

### Task 3: Accounts and auth

**Files:**
- Create: `server/src/auth/routes.js`, `server/src/auth/middleware.js`
- Test: `server/test/auth.test.js`

**Interfaces:**
- Produces: `POST /api/auth/register {email, password (≥8), name, diabetesType, timezone}` → 201 `{ token, user }`; `POST /api/auth/login {email, password}` → 200 `{ token, user }`; `GET /api/me` → `user`. `user = { id, email, name, diabetesType, timezone }`.
- Produces: `requireAuth` middleware setting `req.user`. JWT secret `process.env.JWT_SECRET || 'dev-secret'`, 30-day expiry. Validation with zod.

- [ ] **Step 1: Write failing tests**: register then `/api/me` with Bearer token returns same email; duplicate email → 409; wrong password → 401; short password → 400 with `fields.password`; `/api/me` without token → 401.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement (bcryptjs cost 10).
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): accounts and JWT auth`.

### Task 4: Prescriptions and dose schedule

**Files:**
- Create: `server/src/schedule.js`, `server/src/prescriptions/routes.js`, `server/src/doses/routes.js`
- Test: `server/test/schedule.test.js`, `server/test/prescriptions.test.js`

**Interfaces:**
- Produces: `buildSchedule({ times: string[], startDate, endDate, timezone }, fromISO, toISO) -> string[]` (UTC ISO instants, sorted, within both ranges). Uses luxon `DateTime.fromISO(date + 'T' + time, { zone })`.
- Produces: `materializeDoses(db, userId, fromISO, toISO) -> number` inserts missing `doses` rows (`INSERT OR IGNORE`), returns count added. Called on prescription create (today → +14 days) and by the scheduler daily.
- Produces: `POST /api/prescriptions { doctorName, issuedOn, startDate, endDate, items: [{ name, form, strength, doseText, insulinType?, units?, times: ['HH:mm'] }] }` → 201 `{ prescription, medicines }`; `GET /api/prescriptions` → list with medicines; `DELETE /api/prescriptions/:id` deletes it and its future pending doses.
- Produces: `GET /api/doses?date=YYYY-MM-DD` → doses for that local day with `{ id, medicine: { id, name, form, strength, doseText, units }, scheduledAt, status, respondedAt, skipReason }`.

- [ ] **Step 1: Write failing `schedule.test.js`**:
  - times `['08:00','21:00']`, 2026-01-01..2026-01-03, zone `Asia/Kolkata` → 6 instants, first `2026-01-01T02:30:00.000Z`.
  - DST: times `['08:00']`, zone `America/New_York`, 2026-03-07..2026-03-09 → `13:00Z`, `13:00Z`, `12:00Z`.
  - `fromISO/toISO` window narrower than prescription only returns instants inside it.
- [ ] **Step 2: Write failing `prescriptions.test.js`**: create prescription with 2 items → `GET /api/doses?date=<today>` lists their doses; endDate < startDate → 400 `fields.endDate`; `items: []` → 400; insulin without `units` → 400 `fields['items.0.units']`; duplicate times in one item → 400; another user's prescription id on DELETE → 404.
- [ ] **Step 3:** Run, expect FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run, expect PASS.
- [ ] **Step 6:** Commit `feat(server): prescriptions generate dose schedule`.

### Task 5: "Did you take it?" responses

**Files:**
- Create: `server/src/doses/respond.js`; Modify: `server/src/doses/routes.js`
- Test: `server/test/respond.test.js`

**Interfaces:**
- Produces: `respondToDose(db, { doseId, userId, action, reason?, confirmedByScan?, now: DateTime }) -> dose`, `action ∈ 'taken'|'skipped'|'snooze'`. `taken` stores `taken_late` if `now > scheduled_at + 60 min`. `snooze` sets status `snoozed`, `snoozed_until = now + 15 min`. `skipped` requires a reason from the skip-reason list (default `other`).
- Produces: `markUnconfirmed(db, now) -> number` sets `pending`/`snoozed` doses older than 60 min (by `scheduled_at`, or by `snoozed_until` when snoozed) to `unconfirmed`.
- Produces: `POST /api/doses/:id/respond { action, reason?, confirmedByScan? }` → updated dose.
- Allowed transitions: `pending|snoozed|unconfirmed → taken|taken_late|skipped|snoozed`; `taken|taken_late|skipped → taken|taken_late|skipped` (correction); nothing → `pending`.

- [ ] **Step 1: Write failing tests**: taken at +10 min → `taken`; taken at +90 min → `taken_late`; snooze → `snoozed` with `snoozed_until` +15 min; skip with `reason:'ran_out'` stored; invalid reason → 400; `markUnconfirmed` at +61 min flips a pending dose and leaves a taken one; answering an `unconfirmed` dose with `taken` works (late); another user's dose → 404.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): dose responses and unconfirmed doses`.

### Task 6: Check-ins, questions and glucose readings

**Files:**
- Create: `server/src/questions/bank.js`, `server/src/checkins/routes.js`, `server/src/glucose/routes.js`
- Test: `server/test/checkins.test.js`, `server/test/glucose.test.js`

**Interfaces:**
- Produces: `dailyQuestions(diabetesType) -> Question[]`, `Question = { id, text, kind: 'scale5'|'yesno'|'number'|'choice', options?, min?, max?, unit? }`. Shared ids: `mood`, `energy`, `stress`, `sleep_hours`, `sleep_quality`, `thirst`, `frequent_urination`, `shaky`, `dizzy`, `blurred_vision`, `fatigue`, `meals_count`, `carbs_level` (choice low/medium/high), `exercise_minutes`. Type 1 only: `insulin_site_issue`, `hypo_episode`. Type 2 only: `side_effects` (choice none/stomach/other).
- Produces: `MICRO_POOL: Question[]` (≥ 10 micro-questions, e.g. `after_meal_carbs`, `current_stress`, `activity_now`, `symptom_now`) and `pickMicroQuestion(db, userId, now) -> Question | null` (returns `null` once 3 asked today; random unasked-today question for now; Plan 2 replaces the picker with active learning, same signature).
- Produces: `GET /api/questions/daily`, `GET /api/questions/micro`, `POST /api/questions/micro/:questionId { answer }`; `POST /api/checkins { date, answers }` (upsert by date; unknown ids or out-of-range values → 400), `GET /api/checkins?from&to`.
- Produces: `POST /api/glucose { measuredAt, value, unit: 'mg/dL'|'mmol/L', context }` (mmol/L × 18, rounded; final 20–600 else 400 `fields.value`), `GET /api/glucose?from&to`.

- [ ] **Step 1: Write failing tests**: type1 daily set includes `hypo_episode` and not `side_effects` (and vice versa for type2); check-in upsert same date twice keeps one row with latest answers; `mood: 9` → 400; 4th micro-question of the day → `null` (204 from API); glucose `6.2 mmol/L` → stored 112; `value: 2000` mg/dL → 400; `value: 5` mg/dL → 400.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): check-ins, micro-questions, glucose log`.

### Task 7: Reminder scheduler and Web Push

**Files:**
- Create: `server/src/reminders/scheduler.js`, `server/src/reminders/push.js`, `server/src/reminders/routes.js`, `server/scripts/gen-vapid.js`
- Test: `server/test/reminders.test.js`

**Interfaces:**
- Produces: `dueReminders(db, now) -> Array<{ dose, kind: 'due'|'followup' }>`: `due` when `scheduled_at - leadMinutes ≤ now` and status `pending` and `reminder_sent = 0`; `snoozed` when `snoozed_until ≤ now`; `followup` when still pending at +30 min and `followup_sent = 0`. `leadMinutes` comes from `getLeadMinutes(dose)`, returning 0 now (Plan 2 makes it risk-based, same signature).
- Produces: `tick(db, sender, now)` sends each reminder through `sender.send(subscription, payload)` with payload `{ title: 'Time for <name> <doseText|units u>', body: 'Did you take it?', doseId, actions: ['taken','snooze','skipped'] }`, marks sent flags, then runs `markUnconfirmed` and, at local 00:05, `materializeDoses` for +14 days. `startScheduler(db, sender)` calls `tick` every 60 s.
- Produces: `GET /api/push/vapid-public-key`, `POST /api/push/subscribe { endpoint, keys }`, `GET /api/doses/due` (doses now due or snoozed-and-due for the banner fallback).
- `push.js` wraps `web-push` with keys from `data/vapid.json` (generated by `npm run vapid -w server` and auto-generated on first start if missing). A subscription returning 404/410 is deleted.

- [ ] **Step 1: Write failing tests** with a fake sender: a dose at 08:00 yields one `due` reminder at 08:00 and none on a second tick; still pending at 08:30 → one `followup`; snoozed until 08:15 → reminder at 08:15; a user with no push subscription still gets the dose from `GET /api/doses/due`; sender throwing `{statusCode: 410}` deletes the subscription.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(server): reminder scheduler with web push`.

### Task 8: Patient simulator and seeded demo users

**Files:**
- Create: `ml/package.json`, `ml/src/sim/random.js`, `ml/src/sim/patient.js`, `server/scripts/seed.js`
- Test: `ml/test/patient.test.js`, `server/test/seed.test.js`

**Interfaces:**
- Produces: `mulberry32(seed) -> () => number` (deterministic RNG).
- Produces: `simulatePatient({ diabetesType, days, startDate, timezone, seed, medicines, habits }) -> { doses: [{ medicineName, scheduledAt, status, respondedAt, skipReason }], checkins: [{ date, answers }], glucose: [{ measuredAt, mgDl, context }] }`.
  - `habits = { baseMissRate, weekendMissBoost, eveningMissBoost, stressMissBoost, lateRate }`.
  - Glucose model (explainable on one slide): per 15-min step, `g += carbEffect(meals) − insulinOrDrugEffect(doses taken) − exerciseEffect + drift(type) + noise`, clamped 40–400; missed doses raise glucose over the next 4–8 h; skipped meals after insulin/sulfonylurea lower it. Readings sampled 4×/day (type 2) or 6×/day (type 1) at contexts `fasting`, `after_meal`, `bedtime`.
  - Check-in answers correlate with state: high glucose → more `thirst`/`frequent_urination`; low → `shaky`/`dizzy`; poor sleep → higher miss chance next day.
- Produces: `npm run seed` (root) → resets DB, creates the two demo users from Global Constraints with prescriptions, 60 days of simulated history ending yesterday, and today's pending doses. Riya's habits: evening and Friday/Saturday misses clearly higher (so Plan 2's insight "You often miss your evening dose on Fridays" is true). Exports `seed(db, { today }) -> { users }`.

- [ ] **Step 1: Write failing `patient.test.js`**: same seed → identical output; with `baseMissRate 0.05, weekendMissBoost 0.3` over 120 days weekend miss rate > weekday miss rate by ≥ 0.15; all glucose within 40–400; days with a missed evening dose have higher mean next-morning fasting glucose than days without; type 1 output has 6 readings/day.
- [ ] **Step 2: Write failing `seed.test.js`**: after `seed(openDb(':memory:'), { today: '2026-12-01' })`, both demo users can log in, Riya has ≥ 100 dose rows over 60 days, Friday-evening miss rate > overall miss rate, and doses for 2026-12-01 are `pending`.
- [ ] **Step 3:** Run, expect FAIL.
- [ ] **Step 4:** Implement simulator and seed.
- [ ] **Step 5:** Run, expect PASS.
- [ ] **Step 6:** Commit `feat(ml): patient simulator and demo seed`.

### Task 9: Client scaffold, auth screens, PWA shell

**Files:**
- Create: `client/` via Vite React template; `client/src/api.js`, `client/src/auth/AuthContext.jsx`, `client/src/pages/Login.jsx`, `client/src/pages/Register.jsx`, `client/src/components/Layout.jsx` (bottom tab bar: Today, Meds, Check-in, History, AI Lab placeholder), `client/src/theme.css`, `client/src/device/notifications.js`, `client/src/device/camera.js`, `client/public/sw-push.js`, `client/vite.config.js` (proxy `/api` → 4000, vite-plugin-pwa with manifest name "GlucoPal", theme `#0E9F8E`, icons)
- Test: `client/src/auth/Login.test.jsx`

**Interfaces:**
- Consumes: auth endpoints (Task 3).
- Produces: `api(path, { method, body }) -> Promise<json>` adding Bearer token from `localStorage.glucopal_token`, throwing `ApiError { status, message, fields }`.
- Produces: `useAuth() -> { user, login(email, pw), register(data), logout() }`.
- Produces: `notifications.enable() -> 'granted'|'denied'|'unsupported'` (registers service worker, subscribes with server VAPID key, posts subscription); `camera.open(videoEl, { facingMode: 'environment' }) -> stop()` (used in Plan 3).
- `sw-push.js` shows the notification with action buttons Taken / Snooze 15 min / Skipped; an action click POSTs `/api/doses/:id/respond` (token cached via `postMessage` from the app) and opens the app for "Skipped" to pick a reason.
- Look: calm teal/white health style, 16 px base, large tap targets (≥ 44 px), works 360 px wide up to desktop (centered 480 px column). The Global Constraints footer is on every screen.

- [ ] **Step 1: Write failing test**: Login form submits email/password to mocked `api`, shows server `fields`/message on 401, and on success navigates to `/today`.
- [ ] **Step 2:** Run `npm test -w client`, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS. Also `npm run build -w client` succeeds and `dist/manifest.webmanifest` exists.
- [ ] **Step 5:** Commit `feat(client): scaffold, auth, PWA shell`.

### Task 10: Today screen and "Did you take it?" flow

**Files:**
- Create: `client/src/pages/Today.jsx`, `client/src/components/DoseCard.jsx`, `client/src/components/TakeDoseSheet.jsx`, `client/src/components/DueBanner.jsx`, `client/src/components/MicroQuestion.jsx`
- Test: `client/src/pages/Today.test.jsx`

**Interfaces:**
- Consumes: `GET /api/doses?date`, `POST /api/doses/:id/respond`, `GET /api/doses/due`, `GET/POST /api/questions/micro`.
- Today shows a greeting, a card per dose (time, name, dose/units, status chip), a "Did you take it?" sheet with **Taken / Remind me in 15 min / Skipped** (late is decided by the server) → skip reasons, an "Enable reminders" prompt using `notifications.enable()`, a `DueBanner` polling `/api/doses/due` every 60 s, and one micro-question card when available. Leave a clearly marked `<InsightSlot />` placeholder for Plan 2.
- Button labels: "Taken", "Remind me in 15 min", "Skipped". Skip reasons shown as "Forgot", "Felt fine", "Side effects", "Ran out", "Busy", "Other".

- [ ] **Step 1: Write failing tests**: renders mocked doses with status chips; tapping "Skipped" then "Ran out" posts `{ action:'skipped', reason:'ran_out' }` and updates the chip; when `notifications.enable` returns `'denied'` the due banner still appears for a due dose.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(client): today screen and dose check`.

### Task 11: Prescriptions, Check-in and History screens

**Files:**
- Create: `client/src/pages/Meds.jsx`, `client/src/components/PrescriptionForm.jsx`, `client/src/pages/Checkin.jsx`, `client/src/components/QuestionField.jsx`, `client/src/pages/History.jsx`, `client/src/components/GlucoseChart.jsx`, `client/src/components/AdherenceCalendar.jsx`
- Test: `client/src/components/PrescriptionForm.test.jsx`, `client/src/pages/Checkin.test.jsx`

**Interfaces:**
- Consumes: prescriptions, questions/daily, checkins, glucose endpoints.
- `PrescriptionForm({ initial?, onSaved })`: doctor name, dates, repeatable items (form select; insulin shows type + units; times as chips). `initial` lets Plan 3's OCR pre-fill it. Leave a "Scan prescription" button disabled with "Coming soon" for Plan 3.
- `Checkin` renders `QuestionField` per daily question (scale5 as 5 emoji buttons, yesno toggles, number steppers) plus an optional glucose entry with mg/dL | mmol/L toggle.
- `History`: 30-day adherence calendar (green taken, amber late, red skipped, grey unconfirmed) and a Recharts glucose line with shaded 70–180 band.

- [ ] **Step 1: Write failing tests**: PrescriptionForm shows server field errors (end date) inline; choosing insulin reveals units field; Checkin for type 1 shows "hypo episode" question, submits answers, and converts 6.2 mmol/L before posting (or posts unit so server converts; assert request body has `unit:'mmol/L', value:6.2`).
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Run the full workspace tests `npm test`, then `npm run seed && npm run dev` and log in as `riya@demo.app`; check Today, Meds, Check-in, History render with seeded data at 375 px and desktop width (screenshots saved to `docs/screenshots/plan1/`).
- [ ] **Step 6:** Commit `feat(client): prescriptions, check-in and history screens`.
