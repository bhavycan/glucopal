import { DateTime } from 'luxon';
import { openDb } from '../src/db.js';
import { seed, DEMO_PASSWORD } from '../src/seed.js';
import { ModelRegistry } from '../src/ai/models.js';
import { retrainUser } from '../src/ai/retrain.js';

const timezone = process.env.SEED_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const db = openDb(process.env.DB_PATH || 'data/glucopal.db');
const today = DateTime.now().setZone(timezone).toISODate();
const { users } = seed(db, { today, timezone });
console.log(`Seeded demo users (time zone ${timezone}, today ${today}):`);
console.log(`  riya@demo.app  / ${DEMO_PASSWORD}  (type 2, tablets)`);
console.log(`  arjun@demo.app / ${DEMO_PASSWORD}  (type 1, insulin)`);

const registry = new ModelRegistry({ dir: process.env.GLUCOPAL_MODELS_DIR || 'data/models' });
if (await registry.general()) {
  for (const u of Object.values(users)) {
    const r = await retrainUser(db, registry, u.id);
    console.log(`  personalised ${u.email}: missed-dose ${r.chosen.missed}, glucose ${r.chosen.glucose}`);
  }
} else {
  console.log('\nNo trained models yet: run `npm run pretrain`, then `npm run seed` again, to personalise the demo users.');
}
