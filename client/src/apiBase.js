// Where the GlucoPal server is. On the web the app is served by the same host, so requests stay
// relative ('/api/...'). The Android app must be told: an address saved on the login screen, or one
// built in with VITE_API_BASE.
const KEY = 'glucopal_api';
const clean = (url) => String(url || '').trim().replace(/\/+$/, '');

export function getApiBase() {
  let saved = '';
  try { saved = clean(localStorage.getItem(KEY)); } catch { /* storage unavailable */ }
  return saved || clean(import.meta.env.VITE_API_BASE);
}

export function setApiBase(url) {
  const v = clean(url);
  if (v) localStorage.setItem(KEY, v);
  else localStorage.removeItem(KEY);
}
