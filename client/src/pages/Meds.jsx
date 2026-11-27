import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { amount } from '../format.js';
import PrescriptionForm from '../components/PrescriptionForm.jsx';
import PillTeacher from '../components/PillTeacher.jsx';
import { PillIcon } from '../components/Icons.jsx';

const fmtDate = (d) => new Date(`${d}T00:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const fmtTimes = (ts) => ts.map((t) => new Date(`2000-01-01T${t}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })).join(', ');

export default function Meds() {
  const [params] = useSearchParams();
  const { user, logout } = useAuth();
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [error, setError] = useState(null);

  const [photoCounts, setPhotoCounts] = useState({});
  const [teaching, setTeaching] = useState(null);

  const load = useCallback(() => {
    api('/api/prescriptions').then(setList).catch(setError);
    // Pill photos are extra: without them the screen still works.
    api('/api/pills/samples')
      .then((s) => setPhotoCounts(Object.fromEntries((s || []).map((x) => [x.medicineId, x.embeddings.length]))))
      .catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  async function forget(m) {
    if (!window.confirm(`Forget the pill photos of ${m.name}?`)) return;
    await api(`/api/medicines/${m.id}/pill-samples`, { method: 'DELETE' }).catch(setError);
    load();
  }

  async function stop(p) {
    if (!window.confirm(`Stop the prescription from ${p.doctorName || 'your doctor'}? Past doses stay in your history.`)) return;
    await api(`/api/prescriptions/${p.id}`, { method: 'DELETE' }).catch(setError);
    load();
  }

  if (adding) {
    return (
      <main className="page">
        <h1 className="page-title">Add prescription</h1>
        <p className="page-sub">Enter what your doctor prescribed. GlucoPal builds your dose schedule from it.</p>
        <PrescriptionForm onSaved={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />
      </main>
    );
  }

  const active = (list || []).filter((p) => p.active);
  const past = (list || []).filter((p) => !p.active);
  return (
    <main className="page">
      <h1 className="page-title">Medicines</h1>
      <p className="page-sub">Your prescriptions and dose times.</p>
      {error && <div className="alert" role="alert">{error.message}</div>}
      <button className="btn block" onClick={() => setAdding(true)}>+ Add prescription</button>
      {list && list.length === 0 && <div className="card empty" style={{ marginTop: 12 }}>No prescriptions yet.</div>}
      {active.length > 0 && <h2 className="section-title">Current</h2>}
      {active.map((p) => (
        <PrescriptionCard key={p.id} p={p} onStop={() => stop(p)} photoCounts={photoCounts} onTeach={setTeaching} onForget={forget} />
      ))}
      {past.length > 0 && <h2 className="section-title">Past</h2>}
      {past.map((p) => <PrescriptionCard key={p.id} p={p} />)}
      <div className="card row" style={{ marginTop: 24 }}>
        <div className="grow small"><strong>{user?.name}</strong><br /><span className="muted">{user?.email} · {user?.diabetesType === 'type1' ? 'Type 1' : 'Type 2'}</span></div>
        <button className="btn small light" onClick={logout}>Log out</button>
      </div>
      {teaching && (
        <PillTeacher medicine={teaching} onClose={() => setTeaching(null)} onSaved={() => { setTeaching(null); load(); }} />
      )}
    </main>
  );
}

function PillPhotos({ m, count, onTeach, onForget }) {
  if (m.form === 'insulin' || !onTeach) return null;
  return (
    <div className="row small" style={{ gap: 10, marginTop: 6 }}>
      <button className="link-btn small" onClick={() => onTeach(m)}>
        {count ? `📷 Pill photos: ${count} · Retake` : '📷 Teach pill photos'}
      </button>
      {count > 0 && <button className="link-btn small muted" onClick={() => onForget(m)}>Forget photos</button>}
    </div>
  );
}

function PrescriptionCard({ p, onStop, photoCounts = {}, onTeach, onForget }) {
  return (
    <div className="card">
      <div className="row small muted" style={{ marginBottom: 8 }}>
        <span className="grow">{p.doctorName || 'Prescription'} · {fmtDate(p.startDate)} – {fmtDate(p.endDate)}</span>
        {onStop && <button className="link-btn small" onClick={onStop}>Stop</button>}
      </div>
      {p.medicines.map((m) => (
        <div className="row med-row" key={m.id} style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
          <div className={`dose-icon ${m.form}`}><PillIcon /></div>
          <div className="grow">
            <strong>{m.name}</strong>
            <div className="small muted">{amount(m)}</div>
            <div className="small">{fmtTimes(m.times)}</div>
            <PillPhotos m={m} count={photoCounts[m.id]} onTeach={onTeach} onForget={onForget} />
          </div>
        </div>
      ))}
    </div>
  );
}
