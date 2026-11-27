import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InsightCards, { ColdStartBanner } from './InsightCards.jsx';
import RiskBadge from './RiskBadge.jsx';
import GlucoseRiskCard, { PredictionFeedback } from './GlucoseRiskCard.jsx';
import { api } from '../api.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));

describe('Today AI components', () => {
  beforeEach(() => { api.mockReset(); });

  it('renders insight titles', () => {
    render(<InsightCards insights={[
      { id: 'risky_dose', title: "Tonight's Metformin may be easy to miss", body: 'You were busy', tone: 'warn' },
      { id: 'streak', title: '15-day streak', body: 'Keep going', tone: 'good' },
    ]} />);
    expect(screen.getByText("Tonight's Metformin may be easy to miss")).toBeInTheDocument();
    expect(screen.getByText('15-day streak')).toBeInTheDocument();
  });

  it('shows a risk badge for a high-risk dose and nothing for low', () => {
    const { rerender, container } = render(<RiskBadge level="high" />);
    expect(screen.getByText('Higher risk of missing')).toBeInTheDocument();
    rerender(<RiskBadge level="medium" />);
    expect(screen.getByText('Some risk')).toBeInTheDocument();
    rerender(<RiskBadge level="low" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('tags a safety-rule glucose warning as Rule', () => {
    render(<GlucoseRiskCard glucose={{ label: 'low', source: 'rule', probs: null, reasons: ['Your last reading was low'], horizonHours: 6 }} />);
    expect(screen.getByText('Rule')).toBeInTheDocument();
    expect(screen.getByText('Your last reading was low')).toBeInTheDocument();
  });

  it('shows the model probabilities with an AI model tag', () => {
    render(<GlucoseRiskCard glucose={{ label: 'high', source: 'model', probs: { low: 0.1, normal: 0.3, high: 0.6 }, reasons: [], horizonHours: 6 }} />);
    expect(screen.getByText('AI model')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
  });

  it('posts happened: false when the user taps No', async () => {
    api.mockResolvedValue({ ok: true });
    render(<PredictionFeedback toRate={{ predictionId: 42, label: 'low', madeAt: new Date().toISOString() }} />);
    await userEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(api).toHaveBeenCalledWith('/api/predictions/42/feedback', { method: 'POST', body: { happened: false } });
    expect(await screen.findByText(/thanks/i)).toBeInTheDocument();
  });

  it('shows the cold-start day count', () => {
    render(<ColdStartBanner daysOfData={5} />);
    expect(screen.getByText(/Learning your routine \(day 5 of 14\)/)).toBeInTheDocument();
  });
});
