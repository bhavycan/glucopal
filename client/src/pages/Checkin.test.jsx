import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Checkin from './Checkin.jsx';
import { api } from '../api.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../auth/AuthContext.jsx', () => ({ useAuth: () => ({ user: { id: 1, name: 'Arjun', diabetesType: 'type1' } }) }));

const QUESTIONS = [
  { id: 'mood', text: 'How are you feeling today?', kind: 'scale5', min: 1, max: 5 },
  { id: 'shaky', text: 'Have you felt shaky or sweaty?', kind: 'yesno' },
  { id: 'hypo_episode', text: 'Did you have a low (hypo) episode?', kind: 'yesno' },
];

describe('Checkin', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation(async (path) => {
      if (path === '/api/questions/daily') return QUESTIONS;
      if (path.startsWith('/api/checkins?')) return [];
      if (path === '/api/checkins') return { ok: true };
      if (path === '/api/glucose') return { id: 1, mgDl: 112 };
      throw new Error(`unexpected ${path}`);
    });
  });

  it('shows the type 1 question and submits answers with a mmol/L reading', async () => {
    render(<MemoryRouter><Checkin /></MemoryRouter>);
    expect(await screen.findByText('Did you have a low (hypo) episode?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '4 of 5' }));
    const hypo = screen.getByRole('group', { name: 'Did you have a low (hypo) episode?' });
    await userEvent.click(hypo.querySelector('button[aria-pressed="false"]'));
    await userEvent.click(screen.getByRole('button', { name: 'mmol/L' }));
    await userEvent.type(screen.getByLabelText(/glucose reading/i), '6.2');
    await userEvent.click(screen.getByRole('button', { name: /save check-in/i }));
    const checkin = api.mock.calls.find(([p]) => p === '/api/checkins');
    expect(checkin[1].body.answers).toEqual({ mood: 4, hypo_episode: true });
    const glucose = api.mock.calls.find(([p]) => p === '/api/glucose');
    expect(glucose[1].body).toMatchObject({ value: 6.2, unit: 'mmol/L' });
    expect(await screen.findByText(/saved/i)).toBeInTheDocument();
  });
});
