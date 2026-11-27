import { useEffect, useState } from 'react';
import { api } from '../api.js';
import QuestionField from './QuestionField.jsx';

/** One quick question that helps train the personal model (max 3 a day, picked by the server). */
export default function MicroQuestion() {
  const [q, setQ] = useState(null);
  const [value, setValue] = useState(undefined);
  const [thanks, setThanks] = useState(false);

  useEffect(() => {
    api('/api/questions/micro').then(setQ).catch(() => {});
  }, []);

  async function send(v) {
    setValue(v);
    try {
      await api(`/api/questions/micro/${q.id}`, { method: 'POST', body: { answer: v } });
      setThanks(true);
      setTimeout(() => { setQ(null); setThanks(false); }, 1200);
    } catch { /* keep the card so they can retry */ }
  }

  if (!q) return null;
  return (
    <div className="card soft">
      <div className="small muted" style={{ fontWeight: 700, marginBottom: 6 }}>Quick question · helps GlucoPal learn your routine</div>
      {q.why && <div className="small muted" style={{ marginBottom: 6 }}>{q.why}</div>}
      {thanks ? <div>Thanks! 🙌</div> : <QuestionField question={q} value={value} onChange={send} />}
    </div>
  );
}
