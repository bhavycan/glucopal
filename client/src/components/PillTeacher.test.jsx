import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import PillTeacher from './PillTeacher.jsx';
import Meds from '../pages/Meds.jsx';
import { api } from '../api.js';
import * as camera from '../device/camera.js';
import * as pills from '../vision/pills.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../device/camera.js', () => ({ cameraSupported: vi.fn(), open: vi.fn() }));
vi.mock('../vision/pills.js', () => ({ embedSource: vi.fn(), thumbOf: vi.fn(), readImageFile: vi.fn() }));
vi.mock('../auth/AuthContext.jsx', () => ({ useAuth: () => ({ user: { name: 'Riya', email: 'r@x', diabetesType: 'type2' }, logout: vi.fn() }) }));

const metformin = { id: 4, name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00'] };
const files = (n) => Array.from({ length: n }, (_, i) => new File(['x'], `pill${i}.jpg`, { type: 'image/jpeg' }));

beforeEach(() => {
  vi.clearAllMocks();
  pills.embedSource.mockResolvedValue(Array(512).fill(0.1));
  pills.thumbOf.mockReturnValue('data:image/jpeg;base64,AA');
  pills.readImageFile.mockImplementation(async (f) => ({ name: f.name }));
  api.mockResolvedValue({ medicineId: 4, count: 15 });
});

describe('PillTeacher', () => {
  it('takes 15 photos from the camera and saves them', async () => {
    camera.cameraSupported.mockReturnValue(true);
    camera.open.mockResolvedValue(() => {});
    const onSaved = vi.fn();
    render(<PillTeacher medicine={metformin} onClose={() => {}} onSaved={onSaved} captureDelay={0} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Take 15 photos' }));
    expect(await screen.findByText('15 photos')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save photos' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(15));
    const [path, opts] = api.mock.calls[0];
    expect(path).toBe('/api/medicines/4/pill-samples');
    expect(opts.method).toBe('PUT');
    expect(opts.body.embeddings).toHaveLength(15);
    expect(opts.body.thumbs).toHaveLength(15);
  });

  it('falls back to choosing photos when there is no camera', async () => {
    camera.cameraSupported.mockReturnValue(false);
    render(<PillTeacher medicine={metformin} onClose={() => {}} onSaved={() => {}} />);
    expect(await screen.findByText('Camera not available. Choose photos instead.')).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Choose photos'), files(12));
    expect(await screen.findByText('12 photos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save photos' })).toBeEnabled();
  });

  it('falls back to choosing photos when camera access is blocked', async () => {
    camera.cameraSupported.mockReturnValue(true);
    camera.open.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    render(<PillTeacher medicine={metformin} onClose={() => {}} onSaved={() => {}} />);
    expect(await screen.findByText('Camera access is blocked. Choose photos instead.')).toBeInTheDocument();
    expect(screen.getByLabelText('Choose photos')).toBeInTheDocument();
  });

  it('needs at least 10 photos before saving', async () => {
    camera.cameraSupported.mockReturnValue(false);
    render(<PillTeacher medicine={metformin} onClose={() => {}} onSaved={() => {}} />);
    await userEvent.upload(await screen.findByLabelText('Choose photos'), files(6));
    expect(await screen.findByText('6 photos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save photos' })).toBeDisabled();
    expect(screen.getByText('Take at least 10 photos')).toBeInTheDocument();
  });
});

describe('Meds pill photos', () => {
  it('offers pill photos for tablets but not for insulin', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/api/prescriptions') {
        return [{ id: 1, doctorName: 'Dr. Mehta', startDate: '2026-11-01', endDate: '2026-12-31', active: true, medicines: [
          metformin,
          { id: 5, name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
        ] }];
      }
      if (path === '/api/pills/samples') return [{ medicineId: 4, name: 'Metformin', embeddings: Array(12).fill([0]), thumbs: [] }];
      throw new Error(path);
    });
    render(<MemoryRouter><Meds /></MemoryRouter>);
    const row = (await screen.findByText('Metformin')).closest('.med-row');
    expect(within(row).getByRole('button', { name: /Pill photos: 12/ })).toBeInTheDocument();
    const insulinRow = screen.getByText('Insulin glargine').closest('.med-row');
    expect(within(insulinRow).queryByRole('button', { name: /pill photos/i })).toBeNull();
  });
});
