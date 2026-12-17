import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CartesianGrid, ComposedChart, Legend, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api.js';
import Explainer from '../components/lab/Explainer.jsx';

const pct = (v) => `${Math.round(v * 100)}%`;
const MEALS = [['None', 0], ['Snack', 20], ['Light meal', 40], ['Rice plate', 70], ['Pizza', 90]];
const WHEN = [['Now', 0], ['In 30 min', 30], ['In 1 h', 60], ['In 2 h', 120]];
const clock = (min) => new Date(Date.now() + min * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function ProbBar({ probs, title }) {
  if (!probs) return null;
  return (
    <div className="probbar-wrap">
      <div className="small muted">{title}</div>
      <div className="probbar" role="img" aria-label={`${title}: low ${pct(probs.low)}, in range ${pct(probs.normal)}, high ${pct(probs.high)}`}>
        <span className="low" style={{ width: pct(probs.low) }}>{probs.low > 0.12 ? pct(probs.low) : ''}</span>
        <span className="normal" style={{ width: pct(probs.normal) }}>{probs.normal > 0.12 ? pct(probs.normal) : ''}</span>
        <span className="high" style={{ width: pct(probs.high) }}>{probs.high > 0.12 ? pct(probs.high) : ''}</span>
      </div>
    </div>
  );
}

/** Glucose digital twin: simulate the next 6 hours under "what if" choices. */
export default function DigitalTwin() {
  const [params] = useSearchParams();
  const [s, setS] = useState(() => ({
    carbs: Number(params.get('carbs')) || 0,
    mealInMin: 0,
    exerciseMinutes: Number(params.get('walk')) || 0,
    exerciseInMin: 30,
    rapidUnits: 0,
    skipNextDose: params.get('skip') === '1',
  }));
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    setBusy(true);
    const body = { ...s };
    if (!body.carbs) { delete body.carbs; delete body.mealInMin; }
    const t = setTimeout(() => {
      api('/api/ai/twin', { method: 'POST', body })
        .then((d) => { if (id === seq.current) { setData(d); setError(null); } })
        .catch((e) => id === seq.current && setError(e))
        .finally(() => id === seq.current && setBusy(false));
    }, 180);
    return () => clearTimeout(t);
  }, [s]);

  const chart = useMemo(() => {
    if (!data) return [];
    return data.baseline.points.map((p, i) => ({ min: p.min, baseline: p.mgDl, scenario: data.projected.points[i]?.mgDl }));
  }, [data]);

  const set = (patch) => setS((x) => ({ ...x, ...patch }));
  const ctx = data?.context;
  const sum = data?.projected.summary;
  const changed = s.carbs || s.exerciseMinutes || s.rapidUnits || s.skipNextDose;

  function applySuggestion(sg) {
    const sc = sg.scenario;
    set({
      carbs: sc.meal ? sc.meal.carbs : 0,
      mealInMin: sc.meal ? sc.meal.atMin : 0,
      exerciseMinutes: sc.exercise ? sc.exercise.minutes : 0,
      exerciseInMin: sc.exercise ? sc.exercise.atMin : 30,
      rapidUnits: sc.rapid ? sc.rapid.units : 0,
      skipNextDose: !!sc.skipBasal,
    });
  }

  return (
    <main className="page">
      <Link to="/today" className="link-btn">← Today</Link>
      <h1 className="page-title">Digital twin</h1>
      <p className="page-sub">A simulation of your body for the next 6 hours. Try a choice and see what it does before you make it.</p>

      {error && <div className="alert" role="alert">{error.message}</div>}

      <div className={`card twin-card ${busy ? 'busy' : ''}`}>
        {ctx && (
          <div className="small muted" style={{ marginBottom: 6 }}>
            Starting from {ctx.startG} mg/dL{ctx.lastReadingAt ? ` at ${new Date(ctx.lastReadingAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}
            {ctx.stale && ' (older than 6 h, so log a new reading for a better forecast)'}
          </div>
        )}
        <div style={{ width: '100%', height: 240 }} data-testid="twin-chart">
          <ResponsiveContainer>
            <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="#e7f0ee" vertical={false} />
              <ReferenceArea y1={70} y2={180} fill="#0e9f8e" fillOpacity={0.08} />
              <ReferenceLine y={70} stroke="#d9534f" strokeDasharray="3 3" />
              <ReferenceLine y={180} stroke="#e8a33d" strokeDasharray="3 3" />
              <XAxis dataKey="min" type="number" domain={[0, 360]} ticks={[0, 60, 120, 180, 240, 300, 360]}
                tickFormatter={(m) => (m === 0 ? 'now' : `+${m / 60}h`)} tick={{ fontSize: 11, fill: '#5d7a76' }} />
              <YAxis domain={[40, (max) => Math.max(260, Math.ceil(max / 20) * 20)]} tick={{ fontSize: 11, fill: '#5d7a76' }} />
              <Tooltip labelFormatter={(m) => clock(m)} formatter={(v, n) => [`${v} mg/dL`, n === 'baseline' ? 'Usual day' : 'Your scenario']} />
              <Legend formatter={(n) => (n === 'baseline' ? 'Usual day' : 'Your scenario')} wrapperStyle={{ fontSize: 12 }} />
              <Line dataKey="baseline" stroke="#9fb3b0" strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="scenario" stroke="#0e9f8e" strokeWidth={3} dot={false} animationDuration={350} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {sum && (
          <div className="stat-row" style={{ marginTop: 8 }}>
            <div><strong className={sum.goesHigh ? 'hi' : ''}>{sum.peak}</strong><span>peak · {clock(sum.peakAtMin)}</span></div>
            <div><strong className={sum.goesLow ? 'lo' : ''}>{sum.nadir}</strong><span>lowest</span></div>
            <div><strong>{pct(sum.timeInRange)}</strong><span>time in range</span></div>
          </div>
        )}
      </div>

      <h2 className="section-title">What if…</h2>
      <div className="card">
        <div className="field">
          <span>🍽️ Meal · {s.carbs} g carbs</span>
          <div className="segmented">
            {MEALS.map(([label, g]) => (
              <button key={label} type="button" aria-pressed={s.carbs === g} onClick={() => set({ carbs: g })}>{label}</button>
            ))}
          </div>
          <input className="slider" type="range" min="0" max="150" step="5" value={s.carbs} aria-label="Carbs in grams" onChange={(e) => set({ carbs: Number(e.target.value) })} />
          <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
            {WHEN.map(([label, m]) => (
              <button key={label} type="button" className={`pill-toggle ${s.mealInMin === m ? 'on' : ''}`} onClick={() => set({ mealInMin: m })}>{label}</button>
            ))}
            <Link className="pill-toggle" to="/meal">📷 Snap my meal</Link>
          </div>
        </div>
        <div className="field">
          <span>🚶 Walk · {s.exerciseMinutes} min{s.exerciseMinutes ? `, starting ${clock(s.exerciseInMin)}` : ''}</span>
          <input className="slider" type="range" min="0" max="90" step="5" value={s.exerciseMinutes} aria-label="Walk minutes" onChange={(e) => set({ exerciseMinutes: Number(e.target.value) })} />
          <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
            {WHEN.map(([label, m]) => (
              <button key={label} type="button" className={`pill-toggle ${s.exerciseInMin === m ? 'on' : ''}`} onClick={() => set({ exerciseInMin: m })}>{label}</button>
            ))}
          </div>
        </div>
        {ctx?.hasRapid && (
          <div className="field">
            <span>💉 Mealtime insulin · {s.rapidUnits} units (with the meal)</span>
            <input className="slider" type="range" min="0" max="15" step="1" value={s.rapidUnits} aria-label="Insulin units" onChange={(e) => set({ rapidUnits: Number(e.target.value) })} />
          </div>
        )}
        {ctx?.nextDose && (
          <label className="row small" style={{ gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={s.skipNextDose} onChange={(e) => set({ skipNextDose: e.target.checked })} />
            <span>Skip my next dose ({ctx.nextDose.name} at {clock(ctx.nextDose.atMin)})</span>
          </label>
        )}
        {changed ? <button type="button" className="link-btn" onClick={() => set({ carbs: 0, exerciseMinutes: 0, rapidUnits: 0, skipNextDose: false })}>Reset</button> : null}
      </div>

      {data?.model && (
        <>
          <h2 className="section-title">What the neural network thinks</h2>
          <div className="card">
            <ProbBar probs={data.model.baseline} title="Usual day" />
            <ProbBar probs={data.model.scenario} title="Your scenario" />
            <div className="probbar-legend small muted"><i className="low" /> low <i className="normal" /> in range <i className="high" /> high</div>
            <div className="small muted" style={{ marginTop: 6 }}>
              The same {data.model.kind === 'lstm' ? 'LSTM' : 'dense'} network as on Today ({data.model.source} model), re-run with your choices changed.
              {changed && ['low', 'normal', 'high'].every((k) => Math.abs(data.model.scenario[k] - data.model.baseline[k]) < 0.01) && (
                <> These choices don't change what the network sees: it only knows today's carbs as low, medium or high, and already counts
                any missed dose. Here the twin's curve is the better guide. That is why GlucoPal uses both.</>
              )}
            </div>
          </div>
        </>
      )}

      {data?.suggestions?.length > 0 && (
        <>
          <h2 className="section-title">AI coach · smallest changes that help</h2>
          {data.suggestions.map((sg) => (
            <div key={sg.id} className="card suggestion row">
              <div className="grow">
                <strong>{sg.text}</strong>
                <div className="small muted">
                  Time in range {pct(sg.tirBefore)} → <strong className="good">{pct(sg.tirAfter)}</strong>
                  {sg.riskBefore != null && <> · risk of a {data.problem} {pct(sg.riskBefore)} → {pct(sg.riskAfter)}</>}
                </div>
              </div>
              <button type="button" className="btn small ghost" onClick={() => applySuggestion(sg)}>Try it</button>
            </div>
          ))}
        </>
      )}

      {ctx && (
        <Explainer>
          Two kinds of AI work together here. The <strong>digital twin</strong> is a physiology simulation (food raises glucose,
          medicine and exercise bring it down) that starts from your last reading and replays your real doses: your medicine
          cover is {pct(ctx.coverage)} right now.{ctx.calibration?.calibrated && <> It was calibrated to {ctx.calibration.pairs} pairs of your own readings by least squares (error {ctx.calibration.rmseBefore} → {ctx.calibration.rmseAfter} mg/dL).</>}{' '}
          The <strong>neural network</strong> gives a second opinion from patterns in the data. The <strong>AI coach</strong> searches small
          changes (counterfactuals) and keeps the ones that improve both. A simulation, not medical advice.
        </Explainer>
      )}
    </main>
  );
}
