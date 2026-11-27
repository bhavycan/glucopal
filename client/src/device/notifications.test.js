import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { enable, disable, shareTokenWithServiceWorker } from './notifications.js';
import { api } from '../api.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));

function fakeCaches() {
  const store = new Map();
  return {
    store,
    open: async () => ({
      put: async (k, r) => store.set(k, await r.text()),
      delete: async (k) => store.delete(k),
    }),
  };
}

describe('notifications', () => {
  let caches;
  beforeEach(() => {
    api.mockReset();
    caches = fakeCaches();
    globalThis.caches = caches;
    globalThis.PushManager = function PushManager() {};
    globalThis.Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('granted') };
  });
  afterEach(() => { delete globalThis.caches; delete globalThis.PushManager; delete globalThis.Notification; delete navigator.serviceWorker; });

  it('does not hang when no service worker is registered (dev mode)', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => undefined, ready: new Promise(() => {}) } });
    await expect(enable()).resolves.toBe('unsupported');
  });

  it('stores the token for the service worker without needing a controller', async () => {
    await shareTokenWithServiceWorker('abc');
    expect(caches.store.get('/__token')).toBe('abc');
    await shareTokenWithServiceWorker(null);
    expect(caches.store.has('/__token')).toBe(false);
  });

  it('unsubscribes and tells the server on disable', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const sub = { endpoint: 'https://push/1', unsubscribe };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } });
    api.mockResolvedValue(null);
    await disable();
    expect(api).toHaveBeenCalledWith('/api/push/subscribe', { method: 'DELETE', body: { endpoint: 'https://push/1' } });
    expect(unsubscribe).toHaveBeenCalled();
  });
});
