// The Android app (Capacitor WebView) runs on its own origin, so it needs CORS to call this API.
// Only the app's origins (plus any in CORS_ORIGINS) are allowed; other websites get no CORS headers.
const APP_ORIGINS = ['http://localhost', 'https://localhost', 'capacitor://localhost'];

export function cors() {
  const extra = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowed = new Set([...APP_ORIGINS, ...extra]);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      });
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    return next();
  };
}
