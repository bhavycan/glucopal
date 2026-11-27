import * as webpush from 'web-push';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function loadVapidKeys(path = 'data/vapid.json') {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(webpush.generateVAPIDKeys(), null, 2));
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** A sender backed by Web Push with self-generated VAPID keys (no third-party account). */
export function createWebPushSender({ vapidPath, subject = 'mailto:demo@glucopal.local' } = {}) {
  const keys = loadVapidKeys(vapidPath);
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  return {
    publicKey: keys.publicKey,
    send: (subscription, payload) => webpush.sendNotification(subscription, JSON.stringify(payload)),
  };
}
