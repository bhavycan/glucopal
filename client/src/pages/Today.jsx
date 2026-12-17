import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { enable, notificationStatus, syncDoseReminders } from '../device/notifications.js';
import { greeting, localDate } from '../format.js';
import DoseCard from '../components/DoseCard.jsx';
import TakeDoseSheet from '../components/TakeDoseSheet.jsx';
import DueBanner from '../components/DueBanner.jsx';
import MicroQuestion from '../components/MicroQuestion.jsx';
import InsightCards, { ColdStartBanner } from '../components/InsightCards.jsx';
import GlucoseRiskCard, { PredictionFeedback } from '../components/GlucoseRiskCard.jsx';
import { REFRESH_EVENT } from '../components/Assistant.jsx';

/** What the AI expects today: cold-start note, glucose outlook, feedback on a past warning, insights. */
export function InsightSlot({ prediction, insights, whyOpen = false }) {
  if (!prediction) return null;
  return (
    <>
      {prediction.coldStart && <ColdStartBanner daysOfData={prediction.daysOfData} modelMissing={prediction.modelMissing} />}
      {prediction.glucose ? <GlucoseRiskCard glucose={prediction.glucose} startOpen={whyOpen} /> : (
        <div className="card soft row">
          <div className="grow small"><strong>Log a glucose reading</strong> to see your 6-hour outlook.</div>
          <Link className="btn small ghost" to="/checkin">Add reading</Link>
        </div>
      )}
      <PredictionFeedback key={prediction.toRate?.predictionId} toRate={prediction.toRate} />
      <InsightCards insights={insights} />
    </>
  );
}

const TOOLS = [
  ['/twin', '🧬', 'Digital twin', 'Simulate your next 6 h'],
  ['/meal', '📷', 'Snap a meal', 'AI counts the carbs'],
  ['/report', '📋', 'Doctor report', 'TIR, HbA1c, AGP'],
];

/** Shortcuts to the AI tools, plus the assistant. */
export function AiTools() {
  return (
    <div className="ai-tools">
      {TOOLS.map(([to, icon, title, sub]) => (
        <Link key={to} to={to} className="ai-tool">
          <span className="ai-tool-icon" aria-hidden="true">{icon}</span>
          <strong>{title}</strong>
          <span className="small muted">{sub}</span>
        </Link>
      ))}
      <button type="button" className="ai-tool" onClick={() => window.dispatchEvent(new Event('glucopal:assistant'))}>
        <span className="ai-tool-icon" aria-hidden="true">🎙️</span>
        <strong>Ask GlucoPal</strong>
        <span className="small muted">Talk or type</span>
      </button>
    </div>
  );
}

function ReminderPrompt() {
  const [status, setStatus] = useState(() => notificationStatus());
  if (status === 'granted') return null;
  if (status === 'denied') {
    return <div className="notice small">Reminders are blocked in this browser. GlucoPal will still show a banner here when a dose is due.</div>;
  }
  if (status === 'unsupported') {
    return <div className="notice small">This browser can't show notifications. Keep GlucoPal open, or install it to your home screen, to see reminders.</div>;
  }
  return (
    <div className="card soft row">
      <div className="grow small"><strong>Get a nudge at pill time</strong><br />We'll ask "Did you take it?" right from the notification.</div>
      <button className="btn small" onClick={async () => setStatus(await enable())}>Turn on reminders</button>
    </div>
  );
}

export default function Today() {
  const { user } = useAuth();
  const [doses, setDoses] = useState(null);
  const [error, setError] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [params, setParams] = useSearchParams();
  const [prediction, setPrediction] = useState(null);
  const [insights, setInsights] = useState([]);

  const load = useCallback(() => {
    api(`/api/doses?date=${localDate()}`).then(setDoses).catch(setError);
    // Android app: keep the phone's dose reminders in step with the schedule.
    syncDoseReminders().catch(() => {});
  }, []);
  useEffect(load, [load]);
  // The assistant logged something: reload doses and the AI outlook.
  useEffect(() => {
    const again = () => { load(); setRefreshKey((k) => k + 1); };
    window.addEventListener(REFRESH_EVENT, again);
    return () => window.removeEventListener(REFRESH_EVENT, again);
  }, [load]);

  // Predictions are extra: if the AI is unavailable, Today still works.
  useEffect(() => {
    api('/api/ai/predictions').then(setPrediction).catch(() => {});
    api('/api/ai/insights').then((x) => setInsights(x || [])).catch(() => {});
  }, [refreshKey]);
  const riskOf = (id) => prediction?.doses?.find((d) => d.doseId === id)?.level;

  // Opened from a notification: /today?dose=12&skip=1
  useEffect(() => {
    const id = Number(params.get('dose'));
    if (!id || !doses) return;
    const d = doses.find((x) => x.id === id);
    if (d) setSheet({ dose: d, skip: params.get('skip') === '1' });
    setParams({}, { replace: true });
  }, [params, doses, setParams]);

  async function answer(dose, body) {
    const updated = await api(`/api/doses/${dose.id}/respond`, { method: 'POST', body });
    setDoses((ds) => (ds || []).map((d) => (d.id === updated.id ? updated : d)));
    setRefreshKey((k) => k + 1);
    syncDoseReminders().catch(() => {});
  }

  const done = (doses || []).filter((d) => d.status === 'taken' || d.status === 'taken_late').length;
  return (
    <>
      <DueBanner refreshKey={refreshKey} onAnswer={(d) => setSheet({ dose: d })} />
      <main className="page">
        <p className="muted" style={{ margin: 0 }}>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <h1 className="page-title grow">{greeting()}, {user?.name?.split(' ')[0]}</h1>
          <Link className="btn small ghost" to="/scan">📷 Scan pill</Link>
        </div>
        {doses && doses.length > 0 && (
          <p className="page-sub">{done} of {doses.length} doses taken today</p>
        )}
        <div className="progress" aria-hidden="true"><div style={{ width: `${doses?.length ? (100 * done) / doses.length : 0}%` }} /></div>
        <ReminderPrompt />
        <InsightSlot prediction={prediction} insights={insights} whyOpen={params.get('why') === '1'} />
        <h2 className="section-title">AI tools</h2>
        <AiTools />
        <MicroQuestion />
        <h2 className="section-title">Today's doses</h2>
        {error && <div className="alert" role="alert">{error.message}</div>}
        {doses === null && !error && <div className="card empty">Loading…</div>}
        {doses && doses.length === 0 && (
          <div className="card empty">No doses today. Add your prescription in <strong>Meds</strong> to get started.</div>
        )}
        {doses?.map((d) => <DoseCard key={d.id} dose={d} riskLevel={riskOf(d.id)} onAnswer={(x) => setSheet({ dose: x })} />)}
      </main>
      {sheet && <TakeDoseSheet dose={sheet.dose} startOnSkip={sheet.skip} onAnswer={answer} onClose={() => setSheet(null)} />}
    </>
  );
}
