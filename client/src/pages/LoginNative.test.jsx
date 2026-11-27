import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Login from './Login.jsx';
import { api, ApiError } from '../api.js';
import { isNative } from '../device/platform.js';
import { getApiBase } from '../apiBase.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../device/platform.js', () => ({ isNative: vi.fn() }));
const auth = vi.hoisted(() => ({ login: null }));
vi.mock('../auth/AuthContext.jsx', () => ({ useAuth: () => ({ login: (...a) => auth.login(...a) }) }));

const show = () => render(<MemoryRouter><Login /></MemoryRouter>);

describe('Login in the Android app', () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); auth.login = async () => {}; });

  it('has no server field on the web', () => {
    isNative.mockReturnValue(false);
    show();
    expect(screen.queryByLabelText('Server address')).toBeNull();
  });

  it('saves the server address and tests the connection', async () => {
    isNative.mockReturnValue(true);
    api.mockResolvedValue({ ok: true });
    show();
    await userEvent.type(screen.getByLabelText('Server address'), 'http://192.168.1.10:4000');
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Connected to GlucoPal.')).toBeInTheDocument();
    expect(getApiBase()).toBe('http://192.168.1.10:4000');
    expect(api).toHaveBeenCalledWith('/api/health');
  });

  it('says clearly when the server cannot be reached', async () => {
    isNative.mockReturnValue(true);
    api.mockImplementation(() => new Promise((_, reject) => setTimeout(() => reject(new ApiError(0, 'Cannot reach GlucoPal. Check your connection.')), 5)));
    show();
    await userEvent.type(screen.getByLabelText('Server address'), 'http://10.0.0.9:4000');
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText("Can't reach the GlucoPal server at http://10.0.0.9:4000. Check the address and that your phone is on the same Wi-Fi.")).toBeInTheDocument();
  });

  it('uses the same message when logging in fails to connect', async () => {
    isNative.mockReturnValue(true);
    auth.login = () => new Promise((_, reject) => setTimeout(() => reject(new ApiError(0, 'Cannot reach GlucoPal. Check your connection.')), 5));
    show();
    await userEvent.type(screen.getByLabelText('Server address'), 'http://10.0.0.9:4000');
    await userEvent.type(screen.getByLabelText('Email'), 'riya@demo.app');
    await userEvent.type(screen.getByLabelText('Password'), 'demo1234');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText(/Can't reach the GlucoPal server at http:\/\/10.0.0.9:4000/)).toBeInTheDocument();
  });
});
