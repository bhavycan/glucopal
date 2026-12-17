import { useEffect, useState } from 'react';
import { api } from '../api.js';

const NAME = { low: 'a low', normal: '"in range"', high: 'a high' };
const signed = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;

/** Diverging bars: which inputs pushed the prediction up (teal) or down (amber). */
export function Contributions({ items, limit = 6 }) {
  const shown = items.filter((c) => Math.abs(c.value) >= 0.005).slice(0, limit);
  if (!shown.length) return <div className="small muted">No single input moved this prediction much.</div>;
  const max = Math.max(0.01, ...shown.map((c) => Math.abs(c.value)));
  return (
    <div className="contrib">
      {shown.map((c) => (
        <div className="contrib-row" key={c.id}>
          <span className="small">{c.label}</span>
          <div className="signed-track">
            <div className="zero" />
            <div className={`signed-fill ${c.value < 0 ? 'neg' : 'pos'}`}
              style={{ width: `${(50 * Math.abs(c.value)) / max}%`, left: c.value < 0 ? `${50 - (50 * Math.abs(c.value)) / max}%` : '50%' }} />
          </div>
          <span className="small muted">{signed(c.value)} pts</span>
        </div>
      ))}
    </div>
  );
}

/** "Why?" for today's glucose outlook and the riskiest dose. */
export default function ExplainPanel() {
  const [ex, setEx] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api('/api/ai/explain').then(setEx).catch(setError); }, []);
  if (error) return <div className="small muted">Couldn't load the explanation.</div>;
  if (!ex) return <div className="small muted">Asking the model why…</div>;
  const g = ex.glucose;
  const risky = [...ex.doses].sort((a, b) => b.prob - a.prob)[0];
  return (
    <div className="explain-panel" data-testid="explain-panel">
      {g ? (
        <>
          <div className="small"><strong>Why the model predicts {NAME[g.label]} ({Math.round(g.probs[g.label] * 100)}%)</strong></div>
          <Contributions items={g.contributions} />
        </>
      ) : <div className="small muted">Log a reading to get an explanation of the glucose outlook.</div>}
      {risky && (
        <>
          <div className="small" style={{ marginTop: 12 }}><strong>Why your {risky.medicine} dose is {Math.round(risky.prob * 100)}% likely to be missed</strong></div>
          <Contributions items={risky.contributions} limit={4} />
        </>
      )}
      <div className="small muted" style={{ marginTop: 8 }}>
        Explainable AI (occlusion, a cousin of SHAP): we swap each input for an average person's value, re-run the model and measure how
        much the chance moves. <span className="pos-key">Teal</span> pushes towards the prediction, <span className="neg-key">amber</span> pushes away.
      </div>
    </div>
  );
}
