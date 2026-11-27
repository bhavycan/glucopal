import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Today from './Today.jsx';
import { api } from '../api.js';
import * as notifications from '../device/notifications.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../device/notifications.js', () => ({ enable: vi.fn(), notificationStatus: vi.fn(), shareTokenWithServiceWorker: vi.fn(), syncDoseReminders: vi.fn(async () => 0) }));
vi.mock('../auth/AuthContext.jsx', () => ({ useAuth: () => ({ user: { id: 1, name: 'Riya', diabetesType: 'type2' } }) }));

const iso = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const med = { id: 1, name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet' };

function setup({ doses, due = [], micro = null, predictions = null, insights = [] }) {
  const state = { doses: structuredClone(doses) };
  api.mockImplementation(async (path, opts = {}) => {
    if (path.startsWith('/api/doses?')) return state.doses;
    if (path === '/api/doses/due') return due;
    if (path === '/api/questions/micro') return micro;
    if (path === '/api/ai/predictions') return predictions;
    if (path === '/api/ai/insights') return insights;
    const m = path.match(/^\/api\/doses\/(\d+)\/respond$/);
    if (m) {
      const d = state.doses.find((x) => x.id === Number(m[1]));
      Object.assign(d, { status: opts.body.action === 'skipped' ? 'skipped' : 'taken', skipReason: opts.body.reason });
      return d;
    }
    throw new Error(`unexpected ${path}`);
  });
  return render(<MemoryRouter><Today /></MemoryRouter>);
}

describe('Today', () => {
  beforeEach(() => {
    api.mockReset();
    notifications.notificationStatus.mockReturnValue('granted');
  });

  it('shows each dose with its status', async () => {
    setup({ doses: [
      { id: 1, medicine: med, scheduledAt: iso(8), status: 'taken' },
      { id: 2, medicine: med, scheduledAt: iso(21), status: 'pending' },
    ] });
    const cards = await screen.findAllByTestId('dose-card');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Taken')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Metformin')).toBeInTheDocument();
  });

  it('records a skipped dose with its reason', async () => {
    setup({ doses: [{ id: 2, medicine: med, scheduledAt: iso(0, 1), status: 'pending' }] });
    await userEvent.click(await screen.findByRole('button', { name: /did you take metformin/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Skipped' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ran out' }));
    expect(api).toHaveBeenCalledWith('/api/doses/2/respond', { method: 'POST', body: { action: 'skipped', reason: 'ran_out' } });
    const card = await screen.findByTestId('dose-card');
    expect(await within(card).findByText('Skipped')).toBeInTheDocument();
  });

  it('shows the due banner even when notifications are denied', async () => {
    notifications.notificationStatus.mockReturnValue('prompt');
    notifications.enable.mockResolvedValue('denied');
    const dose = { id: 3, medicine: med, scheduledAt: iso(0, 1), status: 'pending' };
    setup({ doses: [dose], due: [dose] });
    await userEvent.click(await screen.findByRole('button', { name: /turn on reminders/i }));
    expect(await screen.findByText(/reminders are blocked/i)).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(/time for metformin/i);
  });

  it('shows AI predictions: glucose outlook, insights, risk badge and why a question is asked', async () => {
    setup({
      doses: [{ id: 2, medicine: med, scheduledAt: iso(21), status: 'pending' }],
      predictions: {
        coldStart: true, daysOfData: 3, modelMissing: false, toRate: null,
        doses: [{ doseId: 2, prob: 0.8, level: 'high', reasons: [], predictionId: 1 }],
        glucose: { label: 'normal', source: 'model', probs: { low: 0.1, normal: 0.8, high: 0.1 }, reasons: [], horizonHours: 6, predictionId: 2 },
      },
      insights: [{ id: 'risky_dose', title: "Tonight's Metformin may be easy to miss", body: 'Busy day', tone: 'warn' }],
      micro: { id: 'busy_day', text: 'Is today busier than usual?', kind: 'yesno', informs: 'dose', why: "Asked because GlucoPal isn't sure about your next dose" },
    });
    expect(await screen.findByText("Tonight's Metformin may be easy to miss")).toBeInTheDocument();
    expect(await screen.findByText('Looking steady')).toBeInTheDocument();
    expect(await screen.findByText(/day 3 of 14/)).toBeInTheDocument();
    const card = await screen.findByTestId('dose-card');
    expect(await within(card).findByText('Higher risk of missing')).toBeInTheDocument();
    expect(await screen.findByText(/isn't sure about your next dose/)).toBeInTheDocument();
  });

  it('asks for a reading when there is no recent one to forecast from', async () => {
    setup({
      doses: [],
      predictions: { coldStart: false, daysOfData: 20, modelMissing: false, toRate: null, doses: [], glucose: null },
    });
    expect(await screen.findByText(/log a glucose reading/i)).toBeInTheDocument();
  });
});

describe('Today pill scan', () => {
  beforeEach(() => {
    api.mockReset();
    notifications.notificationStatus.mockReturnValue('granted');
  });

  it('links to the pill scanner', async () => {
    setup({ doses: [{ id: 1, medicine: med, scheduledAt: iso(21), status: 'pending' }] });
    expect(await screen.findByRole('link', { name: '📷 Scan pill' })).toHaveAttribute('href', '/scan');
  });
});
