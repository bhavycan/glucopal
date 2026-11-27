import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { localDate } from '../format.js';
import { loadRecognizer, readImageFile } from '../vision/pills.js';
import CameraView from '../components/CameraView.jsx';

const OPEN = ['pending', 'snoozed', 'unconfirmed'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (p) => `${Math.round(p * 100)}%`;

/** Today's open dose of this medicine closest to now. */
function waitingDose(doses, medicineId) {
  const now = Date.now();
  return (doses || [])
    .filter((d) => d.medicine.id === medicineId && OPEN.includes(d.status))
    .sort((a, b) => Math.abs(Date.parse(a.scheduledAt) - now) - Math.abs(Date.parse(b.scheduledAt) - now))[0] || null;
}

/** "What the model sees": the top guesses as bars. */
function RankBars({ ranked, nameOf }) {
  if (!ranked?.length) return null;
  return (
    <div className="rank-bars" aria-label="What the model sees">
      {ranked.slice(0, 3).map((r) => (
        <div className="rank-bar" key={r.medicineId}>
          <span>{nameOf(r.medicineId)}</span>
          <span className="track"><span className="fill" style={{ width: pct(r.prob), display: 'block' }} /></span>
          <span className="muted">{pct(r.prob)}</span>
        </div>
      ))}
    </div>
  );
}

/** Point the camera at a pill: GlucoPal says which of your medicines it is and can log the dose. */
export default function ScanPill({ scanDelay = 600 }) {
  const [params] = useSearchParams();
  const targetId = Number(params.get('dose')) || null;
  const [rec, setRec] = useState(null);
  const [doses, setDoses] = useState(null);
  const [error, setError] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [result, setResult] = useState(null);
  const [logged, setLogged] = useState(false);
  const [busy, setBusy] = useState(false);
  const scanning = useRef(false);

  useEffect(() => {
    loadRecognizer().then(setRec).catch(setError);
    api(`/api/doses?date=${localDate()}`).then(setDoses).catch(setError);
    return () => { scanning.current = false; };
  }, []);

  // Live camera: classify a frame every `scanDelay` ms; a match must hold for two frames in a row.
  const startLive = useCallback(async (video) => {
    if (!rec?.medicines.length) return;
    scanning.current = true;
    let previous = null;
    while (scanning.current) {
      try {
        const r = await rec.classify(video);
        const steady = r.status !== 'match' || (previous?.status === 'match' && previous.medicineId === r.medicineId);
        if (scanning.current) setResult(steady ? r : { status: 'checking' });
        previous = r;
      } catch {
        // The first frames can arrive before the camera is ready; keep trying.
      }
      await sleep(scanDelay);
    }
  }, [rec, scanDelay]);

  async function choose(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !rec) return;
    scanning.current = false;
    setBusy(true);
    try {
      setResult(await rec.classify(await readImageFile(file)));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function logTaken(dose) {
    setBusy(true);
    try {
      await api(`/api/doses/${dose.id}/respond`, { method: 'POST', body: { action: 'taken', confirmedByScan: true } });
      scanning.current = false;
      setLogged(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const nameOf = (id) => rec?.medicines.find((m) => m.medicineId === id)?.name || 'Unknown';
  const target = targetId ? (doses || []).find((d) => d.id === targetId) : null;

  function verdict() {
    if (!result) return null;
    if (result.status === 'checking') return <p className="small muted">Hold still…</p>;
    if (result.status === 'unsure') return <div className="notice">Not sure, try better light</div>;
    if (result.status === 'unknown') return <div className="notice">This doesn&apos;t look like one of your medicines</div>;
    if (result.status !== 'match') return null;
    const name = nameOf(result.medicineId);
    let action;
    if (logged) {
      action = <div className="card soft"><strong>Logged. Confirmed by pill scan.</strong> <Link to="/today">Back to Today</Link></div>;
    } else if (target) {
      action = target.medicine.id === result.medicineId
        ? <button className="btn block" disabled={busy} onClick={() => logTaken(target)}>Confirm {name} taken</button>
        : <div className="alert" role="alert">This looks like {name}, not {target.medicine.name}.</div>;
    } else if (doses) {
      const dose = waitingDose(doses, result.medicineId);
      action = dose
        ? <button className="btn block" disabled={busy} onClick={() => logTaken(dose)}>Log {name} as taken</button>
        : <p className="small muted">No {name} dose is waiting today.</p>;
    }
    return (
      <div className="stack">
        <div className="card"><strong>{name} · {pct(result.confidence)} sure</strong><RankBars ranked={result.ranked} nameOf={nameOf} /></div>
        {action}
      </div>
    );
  }

  return (
    <main className="page">
      <h1 className="page-title">Scan pill</h1>
      <p className="page-sub">
        {target ? `Show the ${target.medicine.name} you are taking.` : 'Hold one pill in front of the camera on a plain background.'}
      </p>
      {error && <div className="alert" role="alert">{error.message}</div>}
      {!rec && !error && <div className="card empty">Loading the pill model…</div>}
      {rec && rec.medicines.length === 0 && (
        <div className="card empty">
          <strong>Teach GlucoPal your pills first</strong>
          <p className="small muted">Take about 15 photos of each tablet on the Medicines screen.</p>
          <Link className="btn small" to="/meds">Go to Medicines</Link>
        </div>
      )}
      {rec && rec.medicines.length > 0 && (
        <>
          {!cameraError && !logged && <CameraView onReady={startLive} onError={setCameraError} />}
          {cameraError && <div className="notice small">{cameraError} Choose a photo instead.</div>}
          <label className="btn block light file-btn" style={{ marginTop: 10 }}>
            Choose a photo
            <input type="file" accept="image/*" capture="environment" onChange={choose} disabled={busy} aria-label="Choose a photo" />
          </label>
          <div style={{ marginTop: 12 }}>{verdict()}</div>
          <p className="small muted" style={{ marginTop: 12 }}>
            GlucoPal knows: {rec.medicines.map((m) => m.name).join(', ')}. A scan only logs a dose when you tap the button.
          </p>
        </>
      )}
    </main>
  );
}
