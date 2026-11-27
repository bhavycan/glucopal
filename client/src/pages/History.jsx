import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { localDate } from '../format.js';
import AdherenceCalendar from '../components/AdherenceCalendar.jsx';
import GlucoseChart from '../components/GlucoseChart.jsx';

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };

export default function History() {
  const [range, setRange] = useState(14);
  const [doses, setDoses] = useState(null);
  const [glucose, setGlucose] = useState(null);
  const [error, setError] = useState(null);
  const from = localDate(daysAgo(29));
  const to = localDate();

  useEffect(() => {
    api(`/api/doses?from=${from}&to=${to}`).then(setDoses).catch(setError);
  }, [from, to]);
  useEffect(() => {
    const start = daysAgo(range - 1); start.setHours(0, 0, 0, 0);
    api(`/api/glucose?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(new Date().toISOString())}`).then(setGlucose).catch(setError);
  }, [range]);

  const answered = (doses || []).filter((d) => !['pending', 'snoozed'].includes(d.status));
  const taken = answered.filter((d) => d.status === 'taken' || d.status === 'taken_late').length;
  return (
    <main className="page">
      <h1 className="page-title">History</h1>
      <p className="page-sub">{answered.length ? `${Math.round((100 * taken) / answered.length)}% of doses taken in the last 30 days` : 'Your last 30 days'}</p>
      {error && <div className="alert" role="alert">{error.message}</div>}
      <div className="card">
        <h2 className="section-title" style={{ marginTop: 0 }}>Doses</h2>
        {doses ? <AdherenceCalendar doses={doses} from={from} to={to} /> : <div className="empty">Loading…</div>}
      </div>
      <div className="card">
        <div className="row">
          <h2 className="section-title grow" style={{ margin: 0 }}>Glucose</h2>
          <div className="segmented" style={{ width: 160 }} role="group" aria-label="Range">
            {[7, 14, 30].map((n) => <button type="button" key={n} aria-pressed={range === n} onClick={() => setRange(n)}>{n}d</button>)}
          </div>
        </div>
        <div style={{ marginTop: 12 }}>{glucose ? <GlucoseChart readings={glucose} /> : <div className="empty">Loading…</div>}</div>
      </div>
    </main>
  );
}
