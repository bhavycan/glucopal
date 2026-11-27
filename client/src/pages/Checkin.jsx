import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { localDate } from '../format.js';
import QuestionField from '../components/QuestionField.jsx';
import Field from '../components/Field.jsx';

const CONTEXTS = [['fasting', 'Fasting'], ['before_meal', 'Before meal'], ['after_meal', 'After meal'], ['bedtime', 'Bedtime'], ['other', 'Other']];

function defaultContext() {
  const h = new Date().getHours();
  return h < 9 ? 'fasting' : h >= 21 ? 'bedtime' : 'other';
}

export default function Checkin() {
  const today = localDate();
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [glucose, setGlucose] = useState({ value: '', unit: 'mg/dL', context: defaultContext() });
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/questions/daily').then(setQuestions).catch(setError);
    api(`/api/checkins?from=${today}&to=${today}`).then((rows) => rows?.[0] && setAnswers(rows[0].answers)).catch(() => {});
  }, [today]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (Object.keys(answers).length) await api('/api/checkins', { method: 'POST', body: { date: today, answers } });
      if (glucose.value !== '') {
        await api('/api/glucose', {
          method: 'POST',
          body: { measuredAt: new Date().toISOString(), value: Number(glucose.value), unit: glucose.unit, context: glucose.context },
        });
        setGlucose((g) => ({ ...g, value: '' }));
      }
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const answered = Object.keys(answers).length;
  return (
    <main className="page">
      <h1 className="page-title">Daily check-in</h1>
      <p className="page-sub">A minute a day teaches GlucoPal what affects you. {questions && `${answered} of ${questions.length} answered.`}</p>
      <form onSubmit={submit} noValidate>
        {error && <div className="alert" role="alert">{error.message}</div>}
        <div className="card">
          <h2 className="section-title" style={{ marginTop: 0 }}>Glucose reading (optional)</h2>
          <div className="segmented" style={{ marginBottom: 10 }} role="group" aria-label="Unit">
            {['mg/dL', 'mmol/L'].map((u) => (
              <button type="button" key={u} aria-pressed={glucose.unit === u} onClick={() => setGlucose({ ...glucose, unit: u })}>{u}</button>
            ))}
          </div>
          <Field label={`Glucose reading (${glucose.unit})`} error={error?.fields?.value}>
            <input className="input" inputMode="decimal" value={glucose.value} placeholder={glucose.unit === 'mg/dL' ? 'e.g. 126' : 'e.g. 7.0'}
              onChange={(e) => setGlucose({ ...glucose, value: e.target.value })} />
          </Field>
          <div className="segmented" role="group" aria-label="When">
            {CONTEXTS.map(([v, l]) => (
              <button type="button" key={v} aria-pressed={glucose.context === v} onClick={() => setGlucose({ ...glucose, context: v })}>{l}</button>
            ))}
          </div>
        </div>
        {questions === null && !error && <div className="card empty">Loading…</div>}
        {questions && (
          <div className="card">
            {questions.map((q) => (
              <QuestionField key={q.id} question={q} value={answers[q.id]} error={error?.fields?.[`answers.${q.id}`]}
                onChange={(v) => { setSaved(false); setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[q.id]; else n[q.id] = v; return n; }); }} />
            ))}
          </div>
        )}
        {saved && <div className="notice" role="status">Saved. Thanks for checking in!</div>}
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save check-in'}</button>
      </form>
    </main>
  );
}
