import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PrescriptionForm from './PrescriptionForm.jsx';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
// A plain function rather than vi.fn(): vitest 5 reported the OCR rejection that the form
// catches as a test failure when the mock was a vi.fn that had been cleared or reset.
const ocr = vi.hoisted(() => ({ read: null }));
vi.mock('../ocr/ocr.js', () => ({ readPrescription: (...args) => ocr.read(...args) }));

const photo = new File(['x'], 'rx.jpg', { type: 'image/jpeg' });
const upload = () => userEvent.upload(screen.getByLabelText('📷 Scan prescription'), photo);

describe('Scan prescription', () => {
  it('pre-fills the form from a scanned prescription', async () => {
    ocr.read = async () => ({ text: 'Dr. Anjali Mehta\nTab. Metformin 500 mg 1-0-1\nTab. Glimepiride 1 mg OD', confidence: 0.9 });
    render(<PrescriptionForm onSaved={() => {}} />);
    await upload();
    expect(await screen.findByText('Found 2 medicines. Check every field before saving. Scanning can misread handwriting.')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Medicine name').map((i) => i.value)).toEqual(['Metformin', 'Glimepiride']);
    expect(screen.getByLabelText("Doctor's name")).toHaveValue('Dr. Anjali Mehta');
  });

  it('keeps what was typed when no medicine is found', async () => {
    ocr.read = async () => ({ text: 'Grocery list\nmilk', confidence: 0.8 });
    render(<PrescriptionForm onSaved={() => {}} />);
    await userEvent.type(screen.getByLabelText("Doctor's name"), 'Dr. Rao');
    await upload();
    expect(await screen.findByText("Couldn't find any medicines in that photo. Fill the form by hand.")).toBeInTheDocument();
    expect(screen.getByLabelText("Doctor's name")).toHaveValue('Dr. Rao');
  });

  it('says when the photo cannot be read', async () => {
    ocr.read = async () => { throw new Error('boom'); };
    render(<PrescriptionForm onSaved={() => {}} />);
    await upload();
    expect(await screen.findByText("Couldn't read that photo (boom). Fill the form by hand.")).toBeInTheDocument();
  });
});
