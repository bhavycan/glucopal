import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { loadRecognizer } from '../../vision/pills.js';
import Explainer from './Explainer.jsx';

const pct = (v) => `${Math.round(v * 100)}%`;

/** Pill recognition: what was taught, how well it does on held-out photos, and the NLM sanity check. */
export function PillSection({ pillCheck }) {
  const [samples, setSamples] = useState(null);
  const [acc, setAcc] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { api('/api/pills/samples').then((s) => setSamples(s || [])).catch(() => setSamples([])); }, []);

  async function measure() {
    setBusy(true);
    setError(null);
    try {
      setAcc(await (await loadRecognizer()).accuracy());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="lab-section">
      <h2 className="section-title">Pill recognition (transfer learning)</h2>
      <Explainer>
        Transfer learning: MobileNet learned to see from 1.2 million photos; GlucoPal only trains the last layer on your pills.
        A photo becomes 512 numbers, and a small classifier picks the closest of your medicines. If the photo is far from every
        pill you taught, it says so instead of guessing.
      </Explainer>
      <div className="card">
        {samples === null && <p className="small muted">Loading…</p>}
        {samples?.length === 0 && <p className="small">Teach your pills on the Medicines screen to see how well GlucoPal recognises them.</p>}
        {samples?.length > 0 && (
          <>
            <p className="small">Your pills: {samples.map((s) => `${s.name} (${s.embeddings.length} photos)`).join(', ')}</p>
            {acc ? (
              <p className="small"><strong>Held-out accuracy: {pct(acc.accuracy)} on {acc.n} photos it never trained on.</strong></p>
            ) : (
              <button className="btn small ghost" disabled={busy} onClick={measure}>{busy ? 'Measuring…' : 'Measure accuracy on my photos'}</button>
            )}
            {error && <div className="alert small" role="alert">{error}</div>}
          </>
        )}
        {pillCheck && (
          <div className="small muted" style={{ marginTop: 8 }}>
            <p style={{ margin: 0 }}>
              Checked on NLM pill photos: {pct(pillCheck.accuracy)} correct on {pillCheck.n} photos, {pct(pillCheck.unknownRejected)} of unknown pills rejected.
            </p>
            <p style={{ margin: 0 }}>Each pill was taught from a single photo, so this is a harder test than the app&apos;s 15 photos.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Prescription OCR: always explained, since it needs no training data. */
export function OcrSection() {
  return (
    <section className="lab-section">
      <h2 className="section-title">Reading prescriptions (OCR)</h2>
      <Explainer>
        Optical character recognition: Tesseract, an LSTM network trained on printed text, reads the words in your photo on this
        device. Simple rules then spot medicine names, strengths and timings such as &quot;1-0-1&quot; or &quot;twice daily&quot;, and fill in the form
        for you to check. Nothing is sent to the internet.
      </Explainer>
    </section>
  );
}
