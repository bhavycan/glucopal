import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, TOKEN_KEY } from '../api.js';
import { shareTokenWithServiceWorker, disable as disablePush } from '../device/notifications.js';

const AuthContext = createContext(null);
const USER_KEY = 'glucopal_user';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; }
  });

  const save = useCallback(({ token, user: u }) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    shareTokenWithServiceWorker(token);
    setUser(u);
    return u;
  }, []);

  const login = useCallback((email, password) => api('/api/auth/login', { method: 'POST', body: { email, password } }).then(save), [save]);
  const register = useCallback((data) => api('/api/auth/register', { method: 'POST', body: data }).then(save), [save]);
  const logout = useCallback(async () => {
    await disablePush(); // needs the token, so it runs before the token is cleared
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    shareTokenWithServiceWorker(null);
    setUser(null);
  }, []);

  // Refresh the profile once per load; a dead token logs out.
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) return;
    api('/api/me').then((u) => { localStorage.setItem(USER_KEY, JSON.stringify(u)); setUser(u); })
      .catch((e) => { if (e.status === 401) logout(); });
  }, [logout]);

  const value = useMemo(() => ({ user, login, register, logout }), [user, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
