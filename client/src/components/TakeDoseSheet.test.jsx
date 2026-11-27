import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TakeDoseSheet from './TakeDoseSheet.jsx';

const dose = (medicine) => ({ id: 12, medicine, scheduledAt: new Date().toISOString(), status: 'pending' });
const show = (d) => render(<MemoryRouter><TakeDoseSheet dose={d} onAnswer={async () => {}} onClose={() => {}} /></MemoryRouter>);

describe('TakeDoseSheet pill scan', () => {
  it('offers to confirm a tablet with a pill scan', () => {
    show(dose({ id: 2, name: 'Glimepiride', form: 'tablet', strength: '1 mg', doseText: '1 tablet' }));
    expect(screen.getByRole('link', { name: '📷 Scan pill to confirm' })).toHaveAttribute('href', '/scan?dose=12');
  });

  it('does not offer a scan for insulin', () => {
    show(dose({ id: 5, name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18 }));
    expect(screen.queryByRole('link', { name: /Scan pill/ })).toBeNull();
  });
});
