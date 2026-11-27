# GlucoPal: personalised diabetes habit app (design)

Working name: **GlucoPal**. Date: 2026-11-24. Status: approved by Bhavy on 2026-11-25.

## 1. Intent and the why

Bhavy's team is presenting one topic for a college course, *Core AI Foundations for Engineering*, in about **two weeks**. The topic is an app for people with diabetes that learns one person's habits and predicts what is likely to happen soon. Their earlier topic, pill detection, becomes one feature of the app.

The grade depends on **both**:
- **a polished, working app** that can be demoed live, and
- **visible AI fundamentals** that the team can explain on slides: what data each model learned from, how it was trained, and how well it does.

The team does **not** need to explain the code, only the fundamentals behind it.

## 2. Goals

1. The user logs medicine doses (taken, late, or skipped), daily check-ins with diabetes-specific questions, how they feel, and optional glucose readings.
2. A **personal model** for each user learns from that history and predicts near-term risks:
   - **Missed-dose risk**: how likely each upcoming scheduled dose is to be missed.
   - **Glucose risk**: how likely a high (>180 mg/dL) or low (<70 mg/dL) is in the next few hours.
3. **Pill recognition**: the user points the camera at a pill and the app says which of *their own* registered medicines it is, with a confidence score.
4. **Insights**: each prediction comes with a plain-language reason (e.g. "You often miss your evening dose on Fridays") and a gentle suggestion.
5. **Feedback loop**: the user can say whether a prediction was right ("Did this happen?"), and that answer becomes new training data.
6. An **"AI Lab" screen** for the presentation: datasets used, the training curve, accuracy and other metrics, feature importance, and before/after personalisation results.
7. **External datasets** are used for pre-training (see section 6).

## 3. Non-goals

- Not a medical device. No dose recommendations, insulin calculations or diagnosis.
- No native iOS/Android app for now. A mobile-first PWA that can later be wrapped for Android.
- No live CGM or device integrations.
- No real multi-tenant production deployment, payments, or app-store release.
- Pill recognition does not cover "any pill in the world". It covers the user's own registered medicines only.

## 4. Anti-goals (failure even if it "works")

- The app tells someone to take or change a dose. It must only warn and remind, and it carries a clear "not medical advice" notice.
- The AI is a black box on the slides. Every model has to be explainable with a named fundamental and a metric.
- The demo depends on the internet, an API key or a paid service. **No external AI APIs** (Bhavy's call).
- The demo fails because the model has no data. A seeded demo user with realistic history must make every screen work on day one.

## 5. Constraints

- **Stack (Bhavy's call):** JavaScript throughout. Backend: Node + Express. Frontend: React + Vite.
- **ML (Bhavy's call, option A):** TensorFlow.js. Risk models train and run on the Node server (`@tensorflow/tfjs-node`, falling back to pure `@tensorflow/tfjs` if the native build fails on the team's machines). Pill recognition runs in the browser (`@tensorflow/tfjs` + MobileNet).
- Two-week timeline, so scope is tight and a polished core beats many half-features.
- Camera access needs `localhost` or HTTPS. Demo on a laptop webcam at minimum; phone demo through an HTTPS tunnel or local cert is a nice-to-have.

## 6. Data

| Source | What it gives | Used for |
|---|---|---|
| **UCI "Diabetes" dataset** (Kahn, UCI id 34): 70 type 1 patients, weeks of timestamped insulin doses, glucose readings, hypo symptoms, meals and exercise events | Real dosing times and glucose patterns | Pre-training the glucose-risk model and the dose-timing features; the AI Lab "real data" slide |
| **Pima Indians Diabetes** (UCI/Kaggle) | Clinical features vs diabetes diagnosis | Optional: a small "fundamentals warm-up" model shown in AI Lab only (classic logistic regression example). Cut first if time is short. |
| **NLM pill image data** (C3PI / Pill Image Recognition Challenge, public from the US National Library of Medicine) | Labelled pill photos | Optional: demo gallery and a sanity test for the recogniser. The recogniser itself uses ImageNet-pre-trained MobileNet. |
| **Built-in JavaScript glucose simulator** (simple meal/insulin/exercise model with noise) | Unlimited virtual patients with habits, missed doses and check-ins | Fills the gap: no public dataset has medicine-adherence habits with check-in answers. Also generates the seeded demo user. |
| **The user's own logs** | Personal history | Personalisation (fine-tuning) |

Datasets are downloaded once by a script, kept in `data/raw/`, and turned into training files by a preprocessing script. The app never needs the internet at demo time.

## 7. Approaches considered

- **A. All JavaScript with TensorFlow.js (chosen by Bhavy).** One language, no keys, runs offline, and shows transfer learning and supervised learning directly.
- **B. Node app plus a Python ML service.** Richer libraries, but it breaks the JavaScript preference and adds a second server to the demo. Rejected for risk in two weeks.
- **C. Hosted AI API for predictions.** Quick, but graders would see a prompt, not a model, and it needs internet and a key. Rejected; Bhavy said no APIs.

## 8. The AI pieces (what the slides explain)

### 8.1 Missed-dose predictor
- **Fundamental:** supervised binary classification, logistic regression then a small neural net (one hidden layer), feature engineering on time series.
- **Features per scheduled dose:** hour of day, day of week, weekend flag, misses in the last 3/7 days, streak length, today's mood/energy/stress from check-in, sleep hours, whether the previous dose was late.
- **Training:** general model pre-trained on simulated patients; then **personalised** by fine-tuning on the user's own history (few epochs, lower learning rate). Shown in AI Lab as "general vs personalised" accuracy.
- **Output:** probability per upcoming dose. If it's high, the app shows an earlier reminder and an insight.

### 8.2 Glucose high/low risk
- **Fundamental:** multi-class classification (low / normal / high in the next 2–4 h) from sliding time windows. A small dense network over windowed features; the windowing and normalisation are the teaching points.
- **Features:** last readings and trend, time since last dose, dose taken or missed, meal/carbs flag, exercise, check-in symptoms (thirst, shakiness, dizziness, fatigue), time of day.
- **Training:** pre-trained on UCI Diabetes + simulator data, fine-tuned per user.
- **Metrics:** confusion matrix, precision/recall for "low" (the dangerous class), and class weighting to deal with imbalance (a fundamental worth a slide).

### 8.3 Pill recognition
- **Fundamental:** transfer learning with a convolutional neural network. MobileNet (pre-trained on ImageNet) produces image embeddings, and a small classifier head is trained on 10–20 photos of each of the user's pills, taken in the app.
- **Flow:** "Add medicine" asks for a few photos; training runs in the browser in seconds. "Scan pill" shows the top match and its confidence; under a threshold it says "Not sure, try better light".
- **Use in the app:** scanning a pill can confirm "I took this dose".

### 8.4 Insights and feedback
- Insights are rule templates filled from model outputs and the strongest features (simple feature importance by permutation), e.g. "Risk of a low tonight is higher than usual: you skipped dinner and exercised."
- Each prediction can be marked "happened / didn't happen"; that label is stored and used in the next retrain. Retraining runs on demand from AI Lab and nightly in the background.

## 9. The app (screens)

```
┌ Today ─────────────────────┐  ┌ Check-in ─────────────────┐
│ Good evening, Riya         │  │ How do you feel? 😞 🙂 😄  │
│ ⚠ 72% chance you miss      │  │ Thirsty? Shaky? Dizzy?    │
│   your 9 PM Metformin      │  │ Sleep hours [ 6 ]         │
│ Glucose risk next 3h: LOW↓ │  │ Glucose reading [ 142 ]   │
│ [Take now] [Scan pill 📷]  │  │ Ate / exercised?          │
└────────────────────────────┘  └───────────────────────────┘
```

1. **Onboarding / login**: simple accounts (email + password, stored hashed) so each user has their own model.
2. **Today**: upcoming doses with miss-risk, current glucose risk, top insight, quick "Taken / Skip / Scan pill".
3. **Prescriptions & medicines**: add a prescription (manual or by photo + OCR), which creates the medicines and schedule; add photos for the pill recogniser.
4. **Check-in**: short daily diabetes questions (mood, energy, stress, sleep, thirst, frequent urination, shakiness, dizziness, blurred vision, meals, exercise, optional glucose reading).
5. **Scan pill**: live camera with prediction overlay.
6. **History**: calendar of doses and check-ins, glucose chart.
7. **Insights**: predictions with reasons and feedback buttons.
8. **AI Lab**: datasets, training curves, metrics, general vs personalised comparison, "Retrain now".

Look and feel: clean, calm health-app style, mobile-first, works on desktop.

## 10. Architecture

- `client/` React + Vite, React Router, a chart library for graphs, TensorFlow.js + MobileNet for pills.
- `server/` Express REST API, SQLite (via `better-sqlite3`) for users, medicines, doses, check-ins, glucose readings, predictions and feedback. Model files are saved per user on disk.
- `ml/` shared training code: feature builders, model definitions, training/evaluation, simulator, dataset preprocessing scripts.
- `npm run seed` creates the demo user with ~60 days of history; `npm run pretrain` builds the general models from the datasets.

## 11. Demo script (what "done" looks like)

1. Log in as the seeded demo user. Today shows a high miss-risk for tonight's dose with a reason.
2. Do a check-in reporting shakiness and a skipped meal, and watch the glucose risk change to "low".
3. Scan a real pill on camera and the app recognises it and logs the dose.
4. Open AI Lab: datasets, training curve, confusion matrix, general vs personalised accuracy; press "Retrain now".

## 12. Builder's calls (left to the implementer)

- Exact model sizes, hyperparameters, window lengths and thresholds.
- Chart and UI component libraries.
- Simulator equations, as long as they are explainable on one slide.
- Folder layout details and test tooling.

## 12a. Bhavy's answers (2026-11-25)

- **Both type 1 and type 2.** Medicines can be tablets/capsules or insulin (rapid, long-acting), each with its own schedule. Onboarding asks the diabetes type and tailors the check-in questions (e.g. insulin users get "units taken" and injection-site questions). The **demo user is type 2 on tablets** so pill scanning fits naturally; a second seeded user is type 1 on insulin to show both. UCI Diabetes (type 1) teaches glucose dynamics; a slide explains how the simulator covers type 2.
- **AI topics are open.** The course covers AI basics, but the goal is a good, impressive app. So, on top of section 8: the glucose model compares a **dense baseline vs a small LSTM** (recurrent network for time series), and AI Lab shows both. Optional if time allows: **k-means clustering** of days into "habit profiles" (e.g. "busy weekday", "lazy Sunday") shown as an insight.
- **PowerPoint deck in scope** (.pptx, ~12–15 slides): problem, app tour with screenshots, each AI fundamental with its chart and metric, datasets, results, limitations and ethics, future work (Android).
- **Web app now, Android later.** Built mobile-first as an installable **PWA** (manifest, offline shell). The React client keeps all device access (camera, storage) behind small wrappers so it can later be wrapped with Capacitor for Android with minimal changes.

## 12c. Bhavy's feedback (2026-11-25, second round)

- **Prescription sets the schedule.** The user adds the prescription their doctor gave them: medicine, dose, form (tablet or insulin), times per day, and start and end dates. Claude's call: the user can also **photograph the prescription**, and on-device OCR (Tesseract.js, no API) pre-fills the form for the user to confirm. This is another AI fundamental for the slides: computer vision for text. Every scheduled dose is generated from the prescription, so adherence is tracked against what the doctor prescribed. A separate doctor login or portal is *not* in scope (Claude's call; it's listed as future work).
- **Pill-time reminders.** Notifications at each dose time through the PWA's service worker (Web Push with self-generated VAPID keys, no third-party service). If the app can't send push (e.g. permission denied), an in-app banner shows instead. Reminders come earlier when the missed-dose model predicts a high risk.
- **Direct "Did you take it?" check.** Each reminder asks directly: **Taken / Taken late / Skipped / Remind me in 15 min**, optionally confirmed by scanning the pill. With no answer after 30–60 minutes, a follow-up asks again; still no answer becomes "unconfirmed", which is itself a training signal. When skipped, one tap asks why (forgot, felt fine, side effects, ran out, busy).
- **More questions to train the personal model.** Beyond the daily check-in: short micro-questions after doses and meals (carbs estimate, stress, activity, sleep quality, symptoms). Claude's call: questions are chosen **adaptively** where the model is least certain. That's *active learning*, presented as a fundamental: "the app asks the questions that teach it the most". Questions are capped at a few per day so it never feels like a chore.

## 12b. Settled after the reviewer check (Claude's calls)

- **Demo results come from the models, honestly.** The seeded demo user's history is designed so the trained models produce the demo moments. On top of the models sits a small, clearly labelled **safety-rule layer** (e.g. shakiness + skipped meal → raise low-glucose alert). The app and AI Lab show which part came from the model and which from a rule. Hybrid "model + rules" is itself presented as a fundamental.
- **Glucose window honesty.** UCI readings are sparse (about four a day), so the glucose prediction is framed as "before your next reading / next few hours". The simulator provides denser data for training.
- **Builder:** Claude builds the app and the PowerPoint deck. The team presents it.
- **Offline:** MobileNet weights are bundled locally so the demo needs no internet.
- **Cold start:** a brand-new user gets the general (pre-trained) model, and the app says so until about two weeks of personal data exist.
- **tfjs-node:** use it if it installs, otherwise fall back to pure `@tensorflow/tfjs`, with model sizes kept small enough to train in under a minute either way.
- **Demo pills:** use at least two visibly different pills (different colour or shape). Vitamins or sweets are fine stand-ins, and the demo user's medicines are named to match them. An "unknown object" case is shown too.

## 13. Calls Claude made (for Bhavy to check)

- Responsive web app instead of a native mobile app.
- Pill recognition limited to the user's own medicines.
- UCI Diabetes as the main external dataset, plus a JavaScript simulator to fill gaps; Pima and NLM pill images are optional extras.
- SQLite and simple email/password accounts.
- Missed-dose and glucose-risk predictions as the two "near-term" predictions.
