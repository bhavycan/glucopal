import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ScanPill from './ScanPill.jsx';
import { api } from '../api.js';
import * as camera from '../device/camera.js';
import * as pills from '../vision/pills.js';

vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('../device/camera.js', () => ({ cameraSupported: vi.fn(), open: vi.fn() }));
vi.mock('../vision/pills.js', () => ({ loadRecognizer: vi.fn(), readImageFile: vi.fn() }));

const iso = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const MET = { id: 1, name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet' };
const GLI = { id: 2, name: 'Glimepiride', form: 'tablet', strength: '1 mg', doseText: '1 tablet' };
const medicines = [{ medicineId: 1, name: 'Metformin', strength: '500 mg', photos: 15 }, { medicineId: 2, name: 'Glimepiride', strength: '1 mg', photos: 15 }];
const match = (medicineId, confidence = 0.94) => ({
  status: 'match', medicineId, confidence, similarity: 0.93,
  ranked: [{ medicineId, prob: confidence }, { medicineId: medicineId === 1 ? 2 : 1, prob: 1 - confidence }],
});
const photo = new File(['x'], 'pill.jpg', { type: 'image/jpeg' });

function setup({ result, doses = [], url = '/scan', taught = medicines, cameraOk = false }) {
  camera.cameraSupported.mockReturnValue(cameraOk);
  camera.open.mockResolvedValue(() => {});
  const classify = vi.fn().mockResolvedValue(result);
  pills.loadRecognizer.mockResolvedValue({ medicines: taught, classify, accuracy: vi.fn() });
  pills.readImageFile.mockResolvedValue({});
  const state = { doses: structuredClone(doses) };
  api.mockImplementation(async (path, opts) => {
    if (path.startsWith('/api/doses?')) return state.doses;
    const m = path.match(/^\/api\/doses\/(\d+)\/respond$/);
    if (m) return { ...state.doses.find((d) => d.id === Number(m[1])), status: 'taken', confirmedByScan: opts.body.confirmedByScan };
    throw new Error(path);
  });
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/scan" element={<ScanPill scanDelay={5} />} /><Route path="/meds" element={<p>Meds page</p>} /></Routes>
    </MemoryRouter>,
  );
  return { classify };
}
const choosePhoto = async () => userEvent.upload(await screen.findByLabelText('Choose a photo'), photo);

describe('Scan pill', () => {
  beforeEach(() => vi.clearAllMocks());

  it('recognises a pill and logs today\'s waiting dose as confirmed by scan', async () => {
    setup({ result: match(1), doses: [
      { id: 10, medicine: MET, scheduledAt: iso(8), status: 'taken' },
      { id: 11, medicine: MET, scheduledAt: iso(21), status: 'pending' },
      { id: 12, medicine: GLI, scheduledAt: iso(8), status: 'pending' },
    ] });
    await choosePhoto();
    expect(await screen.findByText('Metformin · 94% sure')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log Metformin as taken' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/doses/11/respond', { method: 'POST', body: { action: 'taken', confirmedByScan: true } }));
    expect(await screen.findByText('Logged. Confirmed by pill scan.')).toBeInTheDocument();
  });

  it('says it is not sure and offers no logging', async () => {
    setup({ result: { ...match(1, 0.55), status: 'unsure' }, doses: [{ id: 11, medicine: MET, scheduledAt: iso(21), status: 'pending' }] });
    await choosePhoto();
    expect(await screen.findByText('Not sure, try better light')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /as taken/ })).toBeNull();
  });

  it('says an unknown object is not one of your medicines', async () => {
    setup({ result: { status: 'unknown', medicineId: null, confidence: 0.6, similarity: 0.4, ranked: [] }, doses: [{ id: 11, medicine: MET, scheduledAt: iso(21), status: 'pending' }] });
    await choosePhoto();
    expect(await screen.findByText("This doesn't look like one of your medicines")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /as taken/ })).toBeNull();
  });

  it('asks to teach pills first when none are taught', async () => {
    setup({ result: null, taught: [] });
    expect(await screen.findByText('Teach GlucoPal your pills first')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Go to Medicines' }));
    expect(await screen.findByText('Meds page')).toBeInTheDocument();
  });

  it('warns when the pill is not the dose being confirmed', async () => {
    setup({ url: '/scan?dose=12', result: match(1), doses: [{ id: 12, medicine: GLI, scheduledAt: iso(8), status: 'pending' }] });
    await choosePhoto();
    expect(await screen.findByText('This looks like Metformin, not Glimepiride.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
  });

  it('confirms the dose being answered when the pill matches', async () => {
    setup({ url: '/scan?dose=12', result: match(2), doses: [{ id: 12, medicine: GLI, scheduledAt: iso(8), status: 'pending' }] });
    await choosePhoto();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm Glimepiride taken' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/doses/12/respond', { method: 'POST', body: { action: 'taken', confirmedByScan: true } }));
  });

  it('says when no dose of that medicine is waiting today', async () => {
    setup({ result: match(1), doses: [{ id: 10, medicine: MET, scheduledAt: iso(8), status: 'taken' }] });
    await choosePhoto();
    expect(await screen.findByText('No Metformin dose is waiting today.')).toBeInTheDocument();
  });

  it('offers a photo instead when there is no camera', async () => {
    setup({ result: match(1) });
    expect(await screen.findByText('Camera not available. Choose a photo instead.')).toBeInTheDocument();
    expect(screen.getByLabelText('Choose a photo')).toHaveAttribute('capture', 'environment');
  });

  it('scans the live camera and shows a match only once it holds for two frames', async () => {
    const { classify } = setup({ cameraOk: true, result: match(2), doses: [{ id: 12, medicine: GLI, scheduledAt: iso(8), status: 'pending' }] });
    expect(await screen.findByText('Glimepiride · 94% sure')).toBeInTheDocument();
    expect(classify.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
