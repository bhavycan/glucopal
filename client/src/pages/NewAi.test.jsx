import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '../api.js';
import DigitalTwin from './DigitalTwin.jsx';
import DoctorReport from './DoctorReport.jsx';
import Assistant from '../components/Assistant.jsx';
import ExplainPanel from '../components/ExplainPanel.jsx';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
// recharts needs a real layout engine; the tests only check the numbers around the chart.
vi.mock('recharts', async (orig) => {
  const real = await orig();
  return { ...real, ResponsiveContainer: ({ children }) => <div style={{ width: 400, height: 200 }}>{children}</div> };
});

const curve = (start, step) => Array.from({ length: 25 }, (_, i) => ({ min: i * 15, mgDl: start + i * step }));
const twin = (scenarioPeak) => ({
  context: { diabetesType: 'type2', startG: 150, lastReadingAt: new Date().toISOString(), stale: false, coverage: 0.6, calibration: { calibrated: true, pairs: 40, rmseBefore: 12, rmseAfter: 10 }, nextDose: { atMin: 50, name: 'Metformin' }, hasRapid: false },
  baseline: { points: curve(150, -1), summary: { peak: 150, nadir: 126, timeInRange: 1, goesHigh: false, goesLow: false, peakAtMin: 0 } },
  projected: { points: curve(150, 2), summary: { peak: scenarioPeak, nadir: 150, timeInRange: 0.4, goesHigh: scenarioPeak > 180, goesLow: false, peakAtMin: 150 } },
  model: { baseline: { low: 0.05, normal: 0.7, high: 0.25 }, scenario: { low: 0.02, normal: 0.3, high: 0.68 }, kind: 'dense', source: 'general' },
  problem: scenarioPeak > 180 ? 'high' : null,
  suggestions: scenarioPeak > 180 ? [{ id: 'walk20', text: 'Take a 20-minute walk', scenario: { meal: { atMin: 0, carbs: 90 }, exercise: { atMin: 20, minutes: 20 } }, tirBefore: 0.4, tirAfter: 0.7, riskBefore: 0.68, riskAfter: 0.4 }] : [],
});

describe('Digital twin', () => {
  beforeEach(() => api.mockReset());

  it('simulates the carbs from the link, shows the model view and applies a suggestion', async () => {
    api.mockImplementation(async (path, opts) => twin(opts?.body?.carbs ? 230 : 160));
    render(<MemoryRouter initialEntries={['/twin?carbs=90']}><Routes><Route path="/twin" element={<DigitalTwin />} /></Routes></MemoryRouter>);
    expect(await screen.findByText('230')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/api/ai/twin', { method: 'POST', body: expect.objectContaining({ carbs: 90, mealInMin: 0 }) });
    expect(screen.getByText('What the neural network thinks')).toBeInTheDocument();
    expect(screen.getByText('Take a 20-minute walk')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try it' }));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith('/api/ai/twin', { method: 'POST', body: expect.objectContaining({ exerciseMinutes: 20, exerciseInMin: 20 }) }));
  });

  it('can skip the next dose', async () => {
    api.mockImplementation(async () => twin(160));
    render(<MemoryRouter><DigitalTwin /></MemoryRouter>);
    await userEvent.click(await screen.findByLabelText(/Skip my next dose \(Metformin/));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith('/api/ai/twin', { method: 'POST', body: expect.objectContaining({ skipNextDose: true }) }));
  });
});

describe('Doctor report', () => {
  it('shows the AI summary, consensus metrics and anomalies', async () => {
    api.mockResolvedValue({
      patient: { name: 'Riya', diabetesType: 'type2' }, period: { days: 30, from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' }, generatedAt: '2026-12-01T00:00:00Z',
      metrics: { n: 120, mean: 155, sd: 25, cv: 16.2, gmi: 7, tir: 0.86, tbr: 0.01, tbrVeryLow: 0, tar: 0.13, tarVeryHigh: 0.01 },
      previous: { tir: 0.8, gmi: 7.2 },
      agp: Array.from({ length: 24 }, (_, hour) => ({ hour, p5: 90, p25: 120, p50: 140, p75: 160, p95: 200 })),
      anomalies: [{ measuredAt: '2026-11-20T07:30:00Z', mgDl: 312, context: 'fasting', typical: 140, z: 5.2, direction: 'high', clinical: true }],
      adherence: { total: 90, taken: 77, rate: 0.85, medicines: [{ name: 'Metformin', taken: 50, late: 4, missed: 10, rate: 0.83 }], bySlot: { morning: 0.95, afternoon: null, evening: 0.7 }, reasons: {} },
      daily: [{ date: '2026-11-30', mean: 150, adherence: 100 }],
      summary: ['Over the last 30 days, 86% of readings were in range.'],
    });
    render(<MemoryRouter><DoctorReport /></MemoryRouter>);
    expect(await screen.findByText('Over the last 30 days, 86% of readings were in range.')).toBeInTheDocument();
    expect(screen.getByText('7%')).toBeInTheDocument();
    expect(screen.getByText('312')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '90 days' }));
    expect(api).toHaveBeenLastCalledWith('/api/ai/report?days=90');
  });
});

describe('Ask GlucoPal', () => {
  beforeEach(() => api.mockReset());

  it('sends a message, shows the reply with the NLP intent, and refreshes Today', async () => {
    const refreshed = vi.fn();
    window.addEventListener('glucopal:refresh', refreshed);
    api.mockResolvedValue({ intent: 'log_glucose', label: 'Log a glucose reading', confidence: 0.97, entities: { glucose: { mgDl: 142 } }, top: [], reply: 'Saved 142 mg/dL (after meal). Nicely in range.', done: true, refresh: true });
    render(<MemoryRouter><Assistant /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Ask GlucoPal' }));
    await userEvent.click(screen.getByRole('button', { name: /Voice/ }));
    await userEvent.type(screen.getByLabelText('Message'), 'sugar 142 after lunch');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Saved 142 mg/dL (after meal). Nicely in range.')).toBeInTheDocument();
    expect(screen.getByText(/Log a glucose reading · 97%/)).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/api/assistant', { method: 'POST', body: { text: 'sugar 142 after lunch' } });
    expect(refreshed).toHaveBeenCalled();
  });
});

describe('Explain panel', () => {
  it('draws the contributions behind the glucose outlook and the riskiest dose', async () => {
    api.mockResolvedValue({
      glucose: { label: 'high', probs: { low: 0.01, normal: 0.3, high: 0.69 }, contributions: [{ id: 'last_reading', label: 'Your latest readings', value: 0.2 }, { id: 'trend', label: 'Rising or falling trend', value: -0.1 }] },
      doses: [{ doseId: 1, medicine: 'Metformin', prob: 0.6, contributions: [{ id: 'time_of_day', label: 'Time of day', value: 0.13 }] }],
    });
    render(<ExplainPanel />);
    expect(await screen.findByText(/Why the model predicts a high \(69%\)/)).toBeInTheDocument();
    expect(screen.getByText('+20 pts')).toBeInTheDocument();
    expect(screen.getByText('-10 pts')).toBeInTheDocument();
    expect(screen.getByText(/Metformin dose is 60% likely/)).toBeInTheDocument();
  });
});
