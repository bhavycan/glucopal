# GlucoPal Plan 5: Android App with Capacitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wrap the existing React PWA as an installable Android app with Capacitor, keeping one codebase: the app talks to the same Express server over the network, uses native local notifications for pill-time reminders, and keeps the camera features.

**Architecture:** Capacitor 8 serves the built `client/dist` inside an Android WebView. Device access already sits behind `client/src/device/*`; those wrappers gain a native branch chosen by `isNative()`. The API base URL becomes configurable (build-time `VITE_API_BASE`, overridable on the login screen and stored on the device), and the server allows the WebView's origin through CORS. The WebView runs on `http://localhost` (a secure context, so the camera works) with cleartext allowed so a laptop server on the same Wi-Fi can be reached.

**Tech Stack:** @capacitor/core, @capacitor/cli, @capacitor/android, @capacitor/local-notifications (all 8.x), Android SDK, JDK 21, Gradle (wrapper from Capacitor).

**Spec:** `docs/superpowers/specs/2026-11-24-glucopal-design.md` (section 3 "Android later", 12a "wrapped with Capacitor for Android with minimal changes").

## Global Constraints

- One codebase: the web app and the Android app are built from the same `client/` sources; web behaviour must not change.
- No external services: the Android app talks only to the GlucoPal server the user points it at.
- App id `com.glucopal.app`, name `GlucoPal`.
- Reminders on Android are local notifications scheduled on the phone for the user's pending doses (Web Push does not work in a WebView). Tapping one opens `/today?dose=ID`, which already opens "Did you take it?".
- Camera features need the `CAMERA` permission; "Choose photos" stays as the fallback.
- No git repository: tasks end with a test run.

## Review Focus

1. **Server address wrong or server down:** login shows "Can't reach the GlucoPal server at <address>" instead of hanging. Test in Task 2.
2. **Web build unaffected:** with no saved address and no `VITE_API_BASE`, requests stay relative (`/api/...`). Test in Task 1.
3. **CORS:** the server answers preflight for the app's origin and does not open itself to arbitrary origins. Test in Task 1.
4. **Notifications denied on Android:** Today shows the in-app banner path, never throws. Test in Task 3.
5. **Rescheduling twice** (Today reloads): old dose reminders are cancelled before new ones are scheduled, so no duplicates. Test in Task 3.

---

### Task 1: Configurable API base and CORS
- Create `client/src/device/platform.js` (`isNative()` via `Capacitor.isNativePlatform()`), `client/src/apiBase.js` (`getApiBase()`, `setApiBase(url)`: localStorage `glucopal_api` → `import.meta.env.VITE_API_BASE` → `''`; trailing slashes trimmed).
- `client/src/api.js` prefixes `getApiBase()`.
- `server/src/app.js`: CORS middleware allowing `http://localhost`, `https://localhost`, `capacitor://localhost` plus `CORS_ORIGINS` (comma list); answers `OPTIONS` with 204 and `Access-Control-Allow-Headers: Authorization, Content-Type`.
- Tests: `client/src/apiBase.test.js` (default '' → `/api/health`; saved base used; trailing slash trimmed), `server/test/cors.test.js` (allowed origin gets headers and 204 preflight; `https://evil.example` gets none).

### Task 2: Server address on the login screen (Android only)
- `Login.jsx`: when `isNative()`, a "Server address" field (placeholder `http://192.168.1.10:4000`) saved with `setApiBase`, and a "Test connection" button calling `/api/health` → "Connected" or "Can't reach the GlucoPal server at <address>". Login errors with status 0 use the same message.
- Tests: `client/src/pages/LoginNative.test.jsx` (field hidden on web; shown and saved on native; unreachable message).

### Task 3: Native reminders
- `client/src/device/notifications.js`: when `isNative()`, `notificationStatus()` returns the cached native status, `enable()` requests `LocalNotifications` permission, `disable()` cancels pending reminders; new `scheduleDoseReminders(doses)` cancels the previous GlucoPal reminders then schedules one per pending future dose (id = dose id, title "Time for <medicine>", body "<amount> · Did you take it?", `extra.doseId`); new `onReminderTap(handler)`. On web, `scheduleDoseReminders` is a no-op.
- `Today.jsx` calls `scheduleDoseReminders(doses)` after loading; `main.jsx` skips the service worker on native and routes reminder taps to `/today?dose=ID`.
- Tests: `client/src/device/notifications.native.test.js` (mock `@capacitor/local-notifications`: cancels before scheduling, only future pending doses, denied permission returns 'denied').

### Task 4: Capacitor project
- `client/capacitor.config.json` (`appId`, `appName`, `webDir: dist`, `server: { androidScheme: 'http', cleartext: true }`), `npx cap add android`, `CAMERA` permission in the manifest, launcher icons from `client/public/icon-512.png`, scripts `android:sync` / `android:apk` / `android:open` in `client/package.json` and root, README "Android app" section.
- Verify: `npm run build -w client && npx cap sync android` succeeds; `gradlew assembleDebug` produces `app-debug.apk` (with a JDK 21).

### Task 5: Run it
- Install the APK on an Android emulator (system image android-31), log in against the laptop server through `http://10.0.2.2:4000`, check Today loads, screenshot. If no emulator can start, record why.
