import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AiLab from './AiLab.jsx';
import { api, ApiError } from '../api.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));

const pc = (recall, support) => ({ precision: 0.5, recall, f1: 0.5, support });
const REPORT = {
  backend: 'tfjs-node',
  datasets: [
    { name: 'Pima Indians Diabetes', kind: 'external', rows: 768, patients: 768, used: true, usedFor: 'warm-up logistic regression', citation: 'NIDDK' },
    { name: 'GlucoPal virtual patients', kind: 'simulated', rows: 25570, patients: 40, used: true, usedFor: 'both models', citation: 'simulator' },
  ],
  missed: {
    chosen: 'logistic',
    candidates: {
      logistic: { auc: 0.67, accuracy: 0.6, perClass: [pc(0.6, 100), pc(0.7, 20)], cm: [[60, 40], [6, 14]], history: { loss: [1, 0.9], valLoss: [0.7, 0.65] } },
      mlp: { auc: 0.66, accuracy: 0.55, perClass: [pc(0.5, 100), pc(0.8, 20)], cm: [[50, 50], [4, 16]], history: { loss: [1, 0.8], valLoss: [0.7, 0.75] } },
    },
    importance: [{ feature: 'is_weekend', drop: 0.05 }, { feature: 'misses_7d', drop: 0.01 }],
  },
  glucose: {
    chosen: 'lstm',
    majorityBaseline: { class: 'normal', accuracy: 0.71, macroF1: 0.28 },
    candidates: {
      dense: { accuracy: 0.62, macroF1: 0.48, perClass: [pc(0.74, 69), pc(0.61, 1336), pc(0.7, 300)], cm: [[51, 18, 0], [300, 819, 217], [10, 80, 210]], history: { loss: [1], valLoss: [1] } },
      lstm: { accuracy: 0.65, macroF1: 0.5, perClass: [pc(0.31, 69), pc(0.66, 1336), pc(0.72, 300)], cm: [[21, 48, 0], [250, 880, 206], [8, 76, 216]], history: { loss: [1], valLoss: [1] } },
    },
  },
  pima: { rows: 768, auc: 0.81, accuracy: 0.7, weights: [{ feature: 'Glucose', weight: 0.95 }, { feature: 'BloodPressure', weight: -0.28 }] },
};

function setup(lab, retrain = async () => ({ chosen: { missed: 'general', glucose: 'general' } })) {
  api.mockImplementation(async (path, opts) => {
    if (path === '/api/ai/lab') return lab;
    if (path === '/api/ai/retrain' && opts?.method === 'POST') return retrain();
    throw new Error(`unexpected ${path}`);
  });
  return render(<AiLab />);
}

describe('AI Lab', () => {
  beforeEach(() => { api.mockReset(); });

  it('shows every section from the training report', async () => {
    setup({ general: REPORT, personal: null, coldStart: true, daysOfData: 4, backend: 'tfjs-node' });
    for (const h of ['Data', 'Missed-dose model', 'Glucose model', 'Personalisation', 'Warm-up: Pima logistic regression']) {
      expect(await screen.findByRole('heading', { name: h })).toBeInTheDocument();
    }
    expect(screen.getByText('GlucoPal virtual patients')).toBeInTheDocument();
    expect(screen.getAllByText(/What's happening here/).length).toBeGreaterThanOrEqual(5);
  });

  it('highlights a weak low-glucose recall', async () => {
    setup({ general: REPORT, personal: null, coldStart: true, daysOfData: 4, backend: 'tfjs-node' });
    const cell = await screen.findByTestId('recall-lstm-low');
    expect(cell).toHaveTextContent('31%');
    expect(cell).toHaveClass('weak');
  });

  it('shows the pretrain hint when no model has been trained', async () => {
    setup({ general: null, personal: null, coldStart: true, daysOfData: 0, backend: 'unknown' });
    expect(await screen.findByText(/npm run pretrain/)).toBeInTheDocument();
  });

  it('retrains on demand and reports when a retrain is already running', async () => {
    setup({ general: REPORT, personal: null, coldStart: false, daysOfData: 20, backend: 'tfjs-node' }, async () => {
      throw new ApiError(409, 'Already retraining');
    });
    await userEvent.click(await screen.findByRole('button', { name: /retrain now/i }));
    expect(api).toHaveBeenCalledWith('/api/ai/retrain', { method: 'POST' });
    expect(await screen.findByText('Already retraining')).toBeInTheDocument();
  });

  it('explains why the general model was kept', async () => {
    const personal = { missed: { chosen: 'general', reason: 'not enough missed and taken doses in your recent data to compare yet', metrics: { general: { auc: 0.5 }, personal: { auc: 0.5 } } }, feedback: { rated: 0, correct: 0 } };
    setup({ general: REPORT, personal, coldStart: false, daysOfData: 20, backend: 'tfjs-node' });
    expect(await screen.findByText(/not enough missed and taken doses/)).toBeInTheDocument();
  });
});
