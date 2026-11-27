import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AdherenceCalendar, { dayStatus } from './AdherenceCalendar.jsx';

describe('AdherenceCalendar', () => {
  it('rates a day by its worst dose', () => {
    expect(dayStatus(['taken', 'taken'])).toBe('taken');
    expect(dayStatus(['taken', 'taken_late'])).toBe('taken_late');
    expect(dayStatus(['taken', 'unconfirmed'])).toBe('unconfirmed');
    expect(dayStatus(['taken', 'skipped', 'unconfirmed'])).toBe('skipped');
    expect(dayStatus([])).toBe('none');
  });

  it('draws one cell per day with an accessible label', () => {
    const doses = [
      { scheduledAt: '2026-01-05T08:00:00', status: 'taken' },
      { scheduledAt: '2026-01-05T20:00:00', status: 'skipped' },
      { scheduledAt: '2026-01-06T08:00:00', status: 'taken' },
    ];
    render(<AdherenceCalendar doses={doses} from="2026-01-05" to="2026-01-07" />);
    expect(screen.getAllByTestId('cal-day')).toHaveLength(3);
    expect(screen.getByLabelText(/5 Jan.*1 of 2 taken/)).toBeInTheDocument();
  });
});
