// All notification access lives here. The web app uses Web Push through the service worker; the
// Android app (Capacitor) schedules local notifications on the phone for upcoming doses instead.
import { LocalNotifications } from '@capacitor/local-notifications';
import { api } from '../api.js';
import { amount, localDate } from '../format.js';
import { isNative } from './platform.js';

let nativeStatus = 'prompt';
const fromDisplay = (d) => (d === 'granted' ? 'granted' : d === 'denied' ? 'denied' : 'prompt');

const AUTH_CACHE = 'glucopal-auth';
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function notificationStatus() {
  if (isNative()) return nativeStatus;
  if (!supported()) return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : Notification.permission; // granted | denied | prompt
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Ask for permission, subscribe to Web Push and register with the server. */
export async function enable() {
  if (isNative()) {
    const { display } = await LocalNotifications.requestPermissions();
    nativeStatus = fromDisplay(display) === 'granted' ? 'granted' : 'denied';
    if (nativeStatus === 'granted') await syncDoseReminders().catch(() => {});
    return nativeStatus;
  }
  if (!supported()) return 'unsupported';
  // No service worker in `npm run dev`: report it instead of waiting forever on `ready`.
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  try {
    const { publicKey } = await api('/api/push/vapid-public-key');
    const sub = (await reg.pushManager.getSubscription())
      || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
    const json = sub.toJSON();
    await api('/api/push/subscribe', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys } });
    await shareTokenWithServiceWorker(localStorage.getItem('glucopal_token'));
    return 'granted';
  } catch (e) {
    console.warn('push subscribe failed', e);
    return 'unsupported';
  }
}

/** On logout: stop push on this device and forget the subscription on the server. */
export async function disable() {
  if (isNative()) {
    await cancelDoseReminders().catch(() => {});
    return;
  }
  try {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await api('/api/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  } catch (e) {
    console.warn('push unsubscribe failed', e);
  }
}

/**
 * The service worker answers notification buttons itself, so it needs the login token.
 * Written straight to Cache Storage (shared with the worker), so it works even before a worker controls the page.
 */
export async function shareTokenWithServiceWorker(token) {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(AUTH_CACHE);
    if (token) await cache.put('/__token', new Response(token));
    else await cache.delete('/__token');
  } catch { /* storage unavailable: buttons fall back to opening the app */ }
}

// ---------- Android app: local notifications ----------

const DAY = 24 * 3600 * 1000;
const OPEN = ['pending', 'snoozed', 'unconfirmed'];

async function cancelDoseReminders() {
  const { notifications } = await LocalNotifications.getPending();
  const ours = notifications.filter((n) => n.extra?.glucopal).map((n) => ({ id: n.id }));
  if (ours.length) await LocalNotifications.cancel({ notifications: ours });
}

/**
 * Android app: replace the phone's dose reminders with one per open dose in the next two days.
 * Returns how many were scheduled (0 on the web or without permission).
 */
export async function syncDoseReminders(now = new Date()) {
  if (!isNative()) return 0;
  nativeStatus = fromDisplay((await LocalNotifications.checkPermissions()).display);
  if (nativeStatus !== 'granted') return 0;
  const doses = await api(`/api/doses?from=${localDate(now)}&to=${localDate(new Date(now.getTime() + 2 * DAY))}`);
  const notifications = doses
    .filter((d) => OPEN.includes(d.status))
    .map((d) => ({ d, at: new Date(d.status === 'snoozed' && d.snoozedUntil ? d.snoozedUntil : d.scheduledAt) }))
    .filter(({ at }) => at > now)
    .map(({ d, at }) => ({
      id: d.id,
      title: `Time for ${d.medicine.name}`,
      body: `${amount(d.medicine)} · Did you take it?`,
      schedule: { at, allowWhileIdle: true },
      extra: { doseId: d.id, glucopal: true },
    }));
  await cancelDoseReminders();
  if (notifications.length) await LocalNotifications.schedule({ notifications });
  return notifications.length;
}

/** Android app start: learn the permission state and open the dose when a reminder is tapped. */
export async function initNativeNotifications(openDose) {
  nativeStatus = fromDisplay((await LocalNotifications.checkPermissions()).display);
  LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const id = e?.notification?.extra?.doseId;
    if (id) openDose(id);
  });
}
