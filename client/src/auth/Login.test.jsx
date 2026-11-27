import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './AuthContext.jsx';
import Login from '../pages/Login.jsx';
import { api, ApiError } from '../api.js';

vi.mock('../api.js', async (orig) => {
  const real = await orig();
  return { ...real, api: vi.fn() };
});

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/today" element={<p>Today page</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Login', () => {
  beforeEach(() => { api.mockReset(); });

  it('logs in and goes to Today', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/api/auth/login') return { token: 't0k', user: { id: 1, name: 'Riya', email: 'riya@demo.app', diabetesType: 'type2' } };
      throw new Error(`unexpected ${path}`);
    });
    renderLogin();
    await userEvent.type(screen.getByLabelText(/email/i), 'riya@demo.app');
    await userEvent.type(screen.getByLabelText(/password/i), 'demo1234');
    await userEvent.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByText('Today page')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/api/auth/login', { method: 'POST', body: { email: 'riya@demo.app', password: 'demo1234' } });
    expect(localStorage.getItem('glucopal_token')).toBe('t0k');
  });

  it('shows the server message when login fails', async () => {
    api.mockRejectedValue(new ApiError(401, 'Email or password is wrong'));
    renderLogin();
    await userEvent.type(screen.getByLabelText(/email/i), 'x@y.app');
    await userEvent.type(screen.getByLabelText(/password/i), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is wrong');
  });
});
