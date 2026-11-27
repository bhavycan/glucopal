import { useState } from 'react';
import { api } from '../api.js';
import { localDate } from '../format.js';
import Field from './Field.jsx';
import { readPrescription } from '../ocr/ocr.js';
import { parsePrescription } from '../ocr/parsePrescription.js';

const blankItem = () => ({ name: '', form: 'tablet', strength: '', doseText: '1 tablet', insulinType: 'rapid', units: '', times: ['08:00'] });
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };

function nextTime(times) {
  const last = times[times.length - 1] || '08:00';
  const h = (Number(last.slice(0, 2)) + 12) % 24;
  let t = `${String(h).padStart(2, '0')}:${last.slice(3)}`;
  while (times.includes(t)) t = `${String((Number(t.slice(0, 2)) + 1) % 24).padStart(2, '0')}:${t.slice(3)}`;
  return t;
}

function toBody(f) {
  return {
    doctorName: f.doctorName || undefined,
    issuedOn: f.issuedOn || undefined,
    startDate: f.startDate,
    endDate: f.endDate,
    items: f.items.map((it) => ({
      name: it.name.trim(),
      form: it.form,
      strength: it.strength || undefined,
      doseText: it.form === 'insulin' ? undefined : it.doseText || undefined,
      insulinType: it.form === 'insulin' ? it.insulinType : undefined,
      units: it.form === 'insulin' && it.units !== '' ? Number(it.units) : undefined,
      times: [...it.times].sort(),
    })),
  };
}

/** Enter the prescription the doctor gave you, by hand or by scanning a photo of it (OCR). */
export default function PrescriptionForm({ initial = {}, onSaved, onCancel }) {
  const [f, setF] = useState(() => ({
    doctorName: '', issuedOn: localDate(), startDate: localDate(), endDate: addDays(30),
    ...initial,
    items: (initial.items || [blankItem()]).map((it) => ({ ...blankItem(), ...it })),
  }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fe = (k) => error?.fields?.[k];

  const setItem = (i, patch) => setF({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });

  // OCR only pre-fills: the user checks everything and saves.
  const [scanning, setScanning] = useState(null);
  const [scanNote, setScanNote] = useState(null);
  async function scan(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanNote(null);
    setScanning(0);
    try {
      const { text } = await readPrescription(file, { onProgress: setScanning });
      const found = parsePrescription(text, { today: localDate() });
      if (!found.items.length) {
        setScanNote("Couldn't find any medicines in that photo. Fill the form by hand.");
        return;
      }
      setF((cur) => ({
        ...cur,
        doctorName: found.doctorName || cur.doctorName,
        startDate: found.startDate || cur.startDate,
        endDate: found.endDate || cur.endDate,
        items: found.items.map((it) => ({ ...blankItem(), ...it, units: it.units ?? '' })),
      }));
      const n = found.items.length;
      setScanNote(`Found ${n} medicine${n === 1 ? '' : 's'}. Check every field before saving. Scanning can misread handwriting.`);
    } catch (err) {
      setScanNote(`Couldn't read that photo (${err.message}). Fill the form by hand.`);
    } finally {
      setScanning(null);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api('/api/prescriptions', { method: 'POST', body: toBody(f) });
      onSaved?.(saved);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="alert" role="alert">{error.message}</div>}
      <label className={`btn block light file-btn ${scanning !== null ? 'disabled' : ''}`}>
        {scanning !== null ? `Reading prescription… ${Math.round(scanning * 100)}%` : '📷 Scan prescription'}
        <input type="file" accept="image/*" capture="environment" onChange={scan} disabled={scanning !== null} aria-label="📷 Scan prescription" />
      </label>
      {scanNote && <div className="notice small" role="status">{scanNote}</div>}
      <h2 className="section-title">From your doctor</h2>
      <Field label="Doctor's name" error={fe('doctorName')}>
        <input className="input" value={f.doctorName} onChange={(e) => setF({ ...f, doctorName: e.target.value })} placeholder="Dr. …" />
      </Field>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow"><Field label="Start date" error={fe('startDate')}>
          <input className="input" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field></div>
        <div className="grow"><Field label="End date" error={fe('endDate')}>
          <input className="input" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field></div>
      </div>

      <h2 className="section-title">Medicines</h2>
      {fe('items') && <div className="field-error">{fe('items')}</div>}
      {f.items.map((it, i) => {
        const ie = (k) => fe(`items.${i}.${k}`);
        return (
          <div className="card" key={i}>
            <Field label="Medicine name" error={ie('name')}>
              <input className="input" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="e.g. Metformin" />
            </Field>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div className="grow"><Field label="Form" error={ie('form')}>
                <select className="input" value={it.form} onChange={(e) => setItem(i, { form: e.target.value })}>
                  <option value="tablet">Tablet</option>
                  <option value="capsule">Capsule</option>
                  <option value="insulin">Insulin</option>
                </select>
              </Field></div>
              <div className="grow"><Field label="Strength" error={ie('strength')}>
                <input className="input" value={it.strength} onChange={(e) => setItem(i, { strength: e.target.value })} placeholder="500 mg" />
              </Field></div>
            </div>
            {it.form === 'insulin' ? (
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><Field label="Insulin type" error={ie('insulinType')}>
                  <select className="input" value={it.insulinType} onChange={(e) => setItem(i, { insulinType: e.target.value })}>
                    <option value="rapid">Rapid (mealtime)</option>
                    <option value="long">Long-acting</option>
                  </select>
                </Field></div>
                <div className="grow"><Field label="Units per dose" error={ie('units')}>
                  <input className="input" inputMode="decimal" value={it.units} onChange={(e) => setItem(i, { units: e.target.value })} />
                </Field></div>
              </div>
            ) : (
              <Field label="How much each time" error={ie('doseText')}>
                <input className="input" value={it.doseText} onChange={(e) => setItem(i, { doseText: e.target.value })} />
              </Field>
            )}
            <div className="field">
              <span>Times each day</span>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {it.times.map((t, k) => (
                  <span className="time-chip" key={k}>
                    <input type="time" aria-label={`Time ${k + 1}`} value={t}
                      onChange={(e) => setItem(i, { times: it.times.map((x, j) => (j === k ? e.target.value : x)) })} />
                    {it.times.length > 1 && (
                      <button type="button" aria-label={`Remove time ${t}`} onClick={() => setItem(i, { times: it.times.filter((_, j) => j !== k) })}>×</button>
                    )}
                  </span>
                ))}
                <button type="button" className="btn small ghost" onClick={() => setItem(i, { times: [...it.times, nextTime(it.times)] })}>+ Add time</button>
              </div>
              {ie('times') && <div className="field-error">{ie('times')}</div>}
            </div>
            {f.items.length > 1 && (
              <button type="button" className="link-btn" style={{ color: 'var(--red)' }} onClick={() => setF({ ...f, items: f.items.filter((_, j) => j !== i) })}>Remove medicine</button>
            )}
          </div>
        );
      })}
      <button type="button" className="btn block ghost" onClick={() => setF({ ...f, items: [...f.items, blankItem()] })}>+ Add another medicine</button>
      <div className="stack" style={{ marginTop: 18 }}>
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save prescription'}</button>
        {onCancel && <button type="button" className="btn block light" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
