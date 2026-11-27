import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AiLab from './AiLab.jsx';
import { api } from '../api.js';
import * as pills from '../vision/pills.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../vision/pills.js', () => ({ loadRecognizer: vi.fn() }));

const HABITS = {
  k: 2,
  profiles: [
    { name: 'Busy, short-sleep days', days: 8, share: 0.5, missRate: 0.5, means: { stress: 5, sleepHours: 5, exerciseMin: 0, weekendShare: 0.25, meanGlucose: null } },
    { name: 'Routine days', days: 8, share: 0.5, missRate: 0, means: { stress: 1, sleepHours: 8, exerciseMin: 0, weekendShare: 0.25, meanGlucose: null } },
  ],
  insight: { title: 'On your "Busy, short-sleep days" you miss more doses', body: '50% missed on those days vs 25% overall.' },
};
const PILL_CHECK = { accuracy: 0.375, n: 8, unknownRejected: 1, unknownN: 16, source: 'C3PI pill images, U.S. National Library of Medicine' };
const lab = (extra) => ({ general: null, personal: null, coldStart: true, daysOfData: 0, backend: 'tfjs', pillCheck: null, habits: null, ...extra });

function setup(labBody, samples = []) {
  api.mockImplementation(async (path) => {
    if (path === '/api/ai/lab') return labBody;
    if (path === '/api/pills/samples') return samples;
    throw new Error(`unexpected ${path}`);
  });
  render(<AiLab />);
}

describe('AI Lab: vision and habits', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows k-means habit profiles with their miss rates', async () => {
    setup(lab({ habits: HABITS }));
    expect(await screen.findByRole('heading', { name: 'Habit profiles (k-means clustering)' })).toBeInTheDocument();
    expect(screen.getByText('Busy, short-sleep days')).toBeInTheDocument();
    expect(screen.getByText('50% of days · 50% of doses missed · stress 5/5 · 5 h sleep')).toBeInTheDocument();
    expect(screen.getByText('50% missed on those days vs 25% overall.')).toBeInTheDocument();
  });

  it('says habit profiles need two weeks of data', async () => {
    setup(lab());
    expect(await screen.findByText('Habit profiles appear after 14 days of answered doses.')).toBeInTheDocument();
  });

  it('explains pill recognition and lists the taught pills', async () => {
    setup(lab(), [{ medicineId: 1, name: 'Metformin', embeddings: Array(15).fill([0]) }, { medicineId: 2, name: 'Glimepiride', embeddings: Array(15).fill([0]) }]);
    expect(await screen.findByRole('heading', { name: 'Pill recognition (transfer learning)' })).toBeInTheDocument();
    expect(screen.getByText(/MobileNet learned to see from 1.2 million photos; GlucoPal only trains the last layer on your pills/)).toBeInTheDocument();
    expect(await screen.findByText('Your pills: Metformin (15 photos), Glimepiride (15 photos)')).toBeInTheDocument();
  });

  it('measures accuracy on held-out photos on request', async () => {
    pills.loadRecognizer.mockResolvedValue({ accuracy: async () => ({ accuracy: 1, n: 6 }) });
    setup(lab(), [{ medicineId: 1, name: 'Metformin', embeddings: Array(15).fill([0]) }]);
    await userEvent.click(await screen.findByRole('button', { name: 'Measure accuracy on my photos' }));
    expect(await screen.findByText('Held-out accuracy: 100% on 6 photos it never trained on.')).toBeInTheDocument();
  });

  it('asks to teach pills when none are taught', async () => {
    setup(lab());
    expect(await screen.findByText('Teach your pills on the Medicines screen to see how well GlucoPal recognises them.')).toBeInTheDocument();
  });

  it('shows the NLM pill-photo check', async () => {
    setup(lab({ pillCheck: PILL_CHECK }));
    expect(await screen.findByText('Checked on NLM pill photos: 38% correct on 8 photos, 100% of unknown pills rejected.')).toBeInTheDocument();
  });

  it('always explains prescription OCR', async () => {
    setup(lab());
    expect(await screen.findByRole('heading', { name: 'Reading prescriptions (OCR)' })).toBeInTheDocument();
  });
});
