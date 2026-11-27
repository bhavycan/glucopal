# GlucoPal

A personalised diabetes habit app: prescriptions → dose schedule, pill-time reminders with
"Did you take it?", daily check-ins, glucose log and history, pill recognition with the camera and
prescription scanning. Study project, not medical advice.

Needs **Node.js 22 or newer**.

```bash
npm install
npm run setup    # downloads the datasets and the vision AI files, trains the AI models (~1–3 min), seeds two demo users
npm run demo     # builds the app and serves it with reminders working → http://localhost:4173
```

A plain `npm install` works on Windows, macOS and Linux: the project's `.npmrc` sets
`ignore-scripts=true`, so nothing is compiled from C++ source (better-sqlite3 ships ready-made binaries,
and TensorFlow.js falls back to its pure-JavaScript backend).

`npm run setup` runs four steps you can also run alone:
- `npm run data` downloads Pima and the UCI Diabetes dataset (if UCI can't be reached it prints how to get it by hand).
- `npm run vision-assets` downloads MobileNet (pill recognition) and the Tesseract OCR files into `client/public/`, so the camera features work with no internet.
- `npm run pretrain` trains the missed-dose and glucose models and writes the AI Lab report to `server/data/models/`.
- `npm run seed` creates the demo users. Re-run it on the morning of a demo so today's data is fresh.

Optional: `npm run pill-check` downloads a few photos from the US National Library of Medicine pill image
collection and checks the pill recogniser on them (the result appears in AI Lab).

Demo logins (password `demo1234`):
- `riya@demo.app`: type 2, tablets (Metformin, Glimepiride)
- `arjun@demo.app`: type 1, insulin (glargine, aspart)

For development with hot reload use `npm run dev` (http://localhost:5173). Push notifications
need the service worker, which only exists in the built app, so test reminders with `npm run demo`.
In dev mode the in-app "time for your dose" banner still works.

## Camera features

- **Teach your pills:** Medicines → "Teach pill photos" on a tablet or capsule, then take about 15 photos of one pill.
- **Scan a pill:** Today → "Scan pill", or "Scan pill to confirm" when answering a dose.
- **Scan a prescription:** Medicines → Add prescription → "Scan prescription". Always check the pre-filled form before saving.

Browsers only allow the camera on `localhost` or HTTPS. On a phone over plain HTTP, every camera screen
offers "Choose photos" instead, which opens the phone's camera or gallery.

## Android app

The same app is packaged for Android with [Capacitor](https://capacitorjs.com) (project in `client/android/`).
By default the app talks to the GlucoPal server on Render (`https://glucopal.onrender.com`, set in
`client/.env.android`), so it works anywhere with internet. To use the server on your laptop instead, change
**Server address** on the login screen (steps below); on a free Render plan the first request after a quiet
spell can take about a minute while the server wakes up.

```bash
npm run android        # builds the web app, copies it into the Android project, builds the APK
                       # → client/android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open   # opens the project in Android Studio (to run on a phone or emulator)
```

Building needs **JDK 21** and the **Android SDK**; installing Android Studio gives you both. Then:

1. Start the server on the laptop: `npm run demo`.
2. Find the laptop's Wi-Fi address (Windows: `ipconfig`, the IPv4 address, e.g. `192.168.1.10`).
3. Install the APK on the phone (copy it over, or Android Studio ▶ Run), open GlucoPal, enter
   `http://192.168.1.10:4000` as **Server address**, tap **Test connection**, then log in.
   On the Android emulator the laptop is `http://10.0.2.2:4000`.

To build a different address into the app, edit `VITE_API_BASE` in `client/.env.android` and run `npm run android` again.
The Android build goes to `client/dist-android/`, so the web build in `client/dist/` keeps using its own server.
In the app, reminders are phone notifications scheduled for the next two days of doses (refreshed whenever Today opens),
and the camera features work as on the web. If Windows Firewall asks, allow Node.js on private networks so the phone
can reach port 4000.

## Deploy on Render

`render.yaml` describes one Render web service that hosts both the API and the web app (HTTPS included).
In Render: **New → Blueprint**, connect the GitHub repository, then **Apply**. The first build takes about
10–15 minutes: it downloads the datasets and the vision files, trains the models, and builds the web app.

- On the free plan the service sleeps after 15 minutes without visits (the next visit takes ~1 minute to wake it),
  and its disk is wiped on every restart. Each start therefore re-seeds the demo users (`riya@demo.app`,
  `arjun@demo.app`, password `demo1234`); accounts you register yourself do not survive a restart.
  For lasting data, use a paid plan with a persistent disk and set `DB_PATH` to a file on it.
- Reminders run only while the service is awake.
- The Android app can use the Render address as its **Server address** (`https://<your-service>.onrender.com`).

Run all tests with `npm test`.

Layout: `server/` (Express + SQLite API, reminder scheduler), `client/` (React + Vite PWA),
`ml/` (patient simulator, dataset loaders, the TensorFlow.js models and the pill-recognition maths).

The AI: a missed-dose classifier (logistic regression vs MLP), a 6-hour glucose outlook
(dense network vs LSTM), per-user fine-tuning (transfer learning) after 14 days, safety rules
beside the models, active-learning quick questions, k-means habit profiles, pill recognition
(MobileNet transfer learning), prescription OCR (Tesseract), and the **AI Lab** screen that explains it all.
`docs/GlucoPal-AI-Explained.pdf` explains the datasets, models and AI concepts with examples.

## Known issues

`npm audit` reports advisories that need breaking upgrades to clear:
- `tar` and `adm-zip@0.5` come only through the optional `@tensorflow/tfjs-node`, whose install script never runs here.
- `adm-zip@0.6.1` is used only by `npm run data` to unpack the known UCI archive.
- `react-router@6` (open-redirect advisories) needs the move to React Router 7, which is a larger migration.
