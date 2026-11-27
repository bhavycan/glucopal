import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { createWebPushSender } from './reminders/push.js';
import { startScheduler } from './reminders/scheduler.js';
import { setJwtSecret, loadOrCreateSecret } from './auth/middleware.js';
import { ModelRegistry } from './ai/models.js';

if (!process.env.JWT_SECRET) setJwtSecret(loadOrCreateSecret(process.env.JWT_SECRET_PATH || 'data/jwt-secret'));

const db = openDb(process.env.DB_PATH || 'data/glucopal.db');
const push = createWebPushSender({ vapidPath: process.env.VAPID_PATH || 'data/vapid.json' });
const port = Number(process.env.PORT || 4000);
const registry = new ModelRegistry({ dir: process.env.GLUCOPAL_MODELS_DIR || 'data/models' });
// Serve the built web app too when it exists (production / Render). Dev and `npm run demo` use Vite for the web app.
const dist = process.env.GLUCOPAL_STATIC || fileURLToPath(new URL('../../client/dist', import.meta.url));
const staticDir = process.env.SERVE_WEB === '1' && existsSync(dist) ? dist : undefined;
createApp({ db, push, registry, staticDir }).listen(port, () => {
  console.log(`GlucoPal API on http://localhost:${port}`);
  if (staticDir) console.log(`  serving the web app from ${staticDir}`);
});
startScheduler(db, push, registry);
