import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PrescriptionForm from './PrescriptionForm.jsx';
import { api, ApiError } from '../api.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));

describe('PrescriptionForm', () => {
  beforeEach(() => { api.mockReset(); });

  it('shows server field errors inline', async () => {
    api.mockRejectedValue(new ApiError(400, 'Please check the highlighted fields', { endDate: 'End date must be on or after the start date' }));
    render(<PrescriptionForm onSaved={() => {}} />);
    await userEvent.type(screen.getByLabelText('Medicine name'), 'Metformin');
    await userEvent.click(screen.getByRole('button', { name: /save prescription/i }));
    expect(await screen.findByText('End date must be on or after the start date')).toBeInTheDocument();
  });

  it('asks for units and insulin type when insulin is chosen', async () => {
    render(<PrescriptionForm onSaved={() => {}} />);
    expect(screen.queryByLabelText('Units per dose')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Form'), 'insulin');
    expect(screen.getByLabelText('Units per dose')).toBeInTheDocument();
    expect(screen.getByLabelText('Insulin type')).toBeInTheDocument();
  });

  it('sends the prescription with times and calls onSaved', async () => {
    const onSaved = vi.fn();
    api.mockResolvedValue({ prescription: { id: 1 }, medicines: [] });
    render(<PrescriptionForm onSaved={onSaved} initial={{ doctorName: 'Dr. Mehta', items: [{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00'] }] }} />);
    await userEvent.click(screen.getByRole('button', { name: /add time/i }));
    await userEvent.click(screen.getByRole('button', { name: /save prescription/i }));
    const [path, opts] = api.mock.calls[0];
    expect(path).toBe('/api/prescriptions');
    expect(opts.body.doctorName).toBe('Dr. Mehta');
    expect(opts.body.items[0]).toMatchObject({ name: 'Metformin', form: 'tablet', times: ['08:00', '20:00'] });
    expect(onSaved).toHaveBeenCalled();
  });
});
