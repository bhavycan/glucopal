import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getApiBase, setApiBase } from './apiBase.js';
import { api } from './api.js';

describe('API base address', () => {
  beforeEach(() => { localStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 }))); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('keeps requests relative on the web', async () => {
    expect(getApiBase()).toBe('');
    await api('/api/health');
    expect(fetch.mock.calls[0][0]).toBe('/api/health');
  });

  it('uses the saved server address, without a trailing slash', async () => {
    setApiBase('http://192.168.1.10:4000/ ');
    expect(getApiBase()).toBe('http://192.168.1.10:4000');
    await api('/api/health');
    expect(fetch.mock.calls[0][0]).toBe('http://192.168.1.10:4000/api/health');
  });

  it('falls back to the address built into the app', () => {
    vi.stubEnv('VITE_API_BASE', 'http://10.0.2.2:4000');
    expect(getApiBase()).toBe('http://10.0.2.2:4000');
    setApiBase('');
    expect(getApiBase()).toBe('http://10.0.2.2:4000');
  });
});
