import { loadVapidKeys } from '../src/reminders/push.js';
const keys = loadVapidKeys(process.env.VAPID_PATH || 'data/vapid.json');
console.log('VAPID public key:', keys.publicKey);
