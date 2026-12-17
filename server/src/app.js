import express from 'express';
import { join } from 'node:path';
export { HttpError } from './errors.js';
import { authRoutes } from './auth/routes.js';
import { prescriptionRoutes } from './prescriptions/routes.js';
import { doseRoutes } from './doses/routes.js';
import { checkinRoutes } from './checkins/routes.js';
import { glucoseRoutes } from './glucose/routes.js';
import { reminderRoutes } from './reminders/routes.js';
import { aiRoutes } from './ai/routes.js';
import { pillRoutes } from './pills/routes.js';
import { assistantRoutes } from './assistant/routes.js';
import { cors } from './cors.js';
import { ModelRegistry } from './ai/models.js';

/**
 * staticDir: the built web app (client/dist). When given, the same server hosts the app and the API,
 * which is how it runs on Render. Unknown paths without a file extension get index.html so routes like
 * /today survive a page refresh; a missing file such as /assets/x.js stays a 404.
 */
export function createApp({ db, push, registry, staticDir } = {}) {
  const app = express();
  app.locals.db = db;
  app.locals.push = push;
  app.locals.registry = registry || new ModelRegistry({ dir: process.env.GLUCOPAL_MODELS_DIR || 'data/models' });
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use('/api', authRoutes());
  app.use('/api', reminderRoutes());
  app.use('/api', prescriptionRoutes());
  app.use('/api', doseRoutes());
  app.use('/api', checkinRoutes());
  app.use('/api', glucoseRoutes());
  app.use('/api', aiRoutes());
  app.use('/api', pillRoutes());
  app.use('/api', assistantRoutes());

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  if (staticDir) {
    app.use(express.static(staticDir, { index: 'index.html' }));
    app.get(/^[^.]*$/, (req, res) => res.sendFile(join(staticDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const body = { error: status >= 500 ? 'Something went wrong' : err.message };
    if (err.fields) body.fields = err.fields;
    res.status(status).json(body);
  });
  return app;
}
