import { useState } from 'react';
import { api } from '../api.js';
import ExplainPanel from './ExplainPanel.jsx';

const LABEL = { low: 'Risk of a low', normal: 'Looking steady', high: 'Risk of a high' };
const BARS = [['low', 'Low'], ['normal', 'In range'], ['high', 'High']];
const pct = (p) => `${Math.round(p * 100)}%`;

/** The glucose outlook for the next few hours, from the AI model or a safety rule. */
export default function GlucoseRiskCard({ glucose, startOpen = false }) {
  const [why, setWhy] = useState(startOpen);
  if (!glucose) return null;
  const { label, source, probs, reasons = [], horizonHours = 6 } = glucose;
  return (
    <div className={`card glucose-risk ${label}`} data-testid="glucose-risk">
      <div className="row" style={{ gap: 8 }}>
        <div className="grow">
          <div className="small muted">Next {horizonHours} hours</div>
          <strong style={{ fontSize: '1.1rem' }}>{LABEL[label] || label}</strong>
        </div>
        <span className={`chip ${source === 'rule' ? 'rule-tag' : 'model-tag'}`}>{source === 'rule' ? 'Rule' : 'AI model'}</span>
      </div>
      {probs && (
        <div className="meter" aria-label="Predicted chances">
          {BARS.map(([k, name]) => (
            <div key={k} className="meter-row">
              <span className="small">{name}</span>
              <div className="meter-track"><div className={`meter-fill ${k}`} style={{ width: pct(probs[k] || 0) }} /></div>
              <span className="small">{pct(probs[k] || 0)}</span>
            </div>
          ))}
        </div>
      )}
      {reasons.length > 0 && (
        <ul className="reasons small">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      )}
      <button type="button" className="link-btn why-btn" aria-expanded={why} onClick={() => setWhy((w) => !w)}>
        {why ? 'Hide explanation' : '🔍 Why? Explain this prediction'}
      </button>
      {why && <ExplainPanel />}
    </div>
  );
}

/** Asks whether a past low/high warning came true; the answer is used when the model retrains. */
export function PredictionFeedback({ toRate }) {
  const [done, setDone] = useState(false);
  if (!toRate) return null;
  async function send(happened) {
    try {
      await api(`/api/predictions/${toRate.predictionId}/feedback`, { method: 'POST', body: { happened } });
      setDone(true);
    } catch { /* leave the buttons so they can retry */ }
  }
  const when = new Date(toRate.madeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <div className="card soft">
      {done ? <div>Thanks, that helps GlucoPal get better.</div> : (
        <>
          <div className="small">At {when} GlucoPal warned your glucose might go <strong>{toRate.label}</strong>. Did this happen?</div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn small" onClick={() => send(true)}>Yes</button>
            <button className="btn small ghost" onClick={() => send(false)}>No</button>
          </div>
        </>
      )}
    </div>
  );
}
