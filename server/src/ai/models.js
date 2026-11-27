import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadModel } from '@glucopal/ml';

// A model without its normaliser (e.g. an interrupted save) can't be used.
const pack = (loaded) => (loaded?.meta?.norm ? { model: loaded.model, norm: loaded.meta.norm, kind: loaded.meta.kind, meta: loaded.meta } : null);

/** Finds and caches the general models and each user's personal models on disk. */
export class ModelRegistry {
  constructor({ dir }) {
    this.dir = dir;
    this.cache = new Map();
  }

  userDir(userId) {
    return join(this.dir, `user-${userId}`);
  }

  report() {
    const p = join(this.dir, 'report.json');
    try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; } catch { return null; }
  }

  /** Result of the optional NLM pill-photo check (`npm run pill-check`), or null. */
  pillCheck() {
    const p = join(this.dir, 'pill-check.json');
    try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; } catch { return null; }
  }

  userReport(userId) {
    const p = join(this.userDir(userId), 'report.json');
    try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; } catch { return null; }
  }

  /** The general models, reloaded when a new pretrain run rewrites report.json. Never caches "none yet". */
  async general() {
    let stamp = null;
    try { stamp = statSync(join(this.dir, 'report.json')).mtimeMs; } catch { /* not trained yet */ }
    if (stamp !== this.stamp) {
      this.cache.clear();
      this.stamp = stamp;
    }
    if (!this.cache.has('general')) {
      const missed = pack(await loadModel(join(this.dir, 'general', 'missed')));
      const glucose = pack(await loadModel(join(this.dir, 'general', 'glucose')));
      if (!missed || !glucose) return null;
      this.cache.set('general', { missed, glucose });
    }
    return this.cache.get('general');
  }

  /** The user's models: personal where one was chosen, otherwise general. */
  async forUser(userId) {
    const key = `user-${userId}`;
    if (!this.cache.has(key)) {
      const general = await this.general();
      if (!general) return null;
      const personal = {};
      for (const kind of ['missed', 'glucose']) {
        personal[kind] = pack(await loadModel(join(this.userDir(userId), kind)));
      }
      this.cache.set(key, {
        missed: personal.missed || general.missed,
        glucose: personal.glucose || general.glucose,
        chosen: { missed: personal.missed ? 'personal' : 'general', glucose: personal.glucose ? 'personal' : 'general' },
      });
    }
    return this.cache.get(key);
  }

  invalidate(userId) {
    if (userId == null) this.cache.clear();
    else this.cache.delete(`user-${userId}`);
  }
}
