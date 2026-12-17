import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar } from 'recharts';
import { api } from '../api.js';

const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const PERIODS = [7, 14, 30, 90];
const CONTEXT = { fasting: 'Fasting', before_meal: 'Before meal', after_meal: 'After meal', bedtime: 'Bedtime', other: 'Other' };

function Kpi({ label, value, goal, ok }) {
  return (
    <div className={`kpi ${ok == null ? '' : ok ? 'ok' : 'bad'}`}>
      <strong>{value}</strong>
      <span>{label}</span>
      {goal && <em>{goal}</em>}
    </div>
  );
}

/** Stacked time-in-ranges bar, the way clinics show it. */
function RangeBar({ m }) {
  const parts = [
    ['vhigh', 'Very high >250', m.tarVeryHigh],
    ['high', 'High 181–250', m.tar - m.tarVeryHigh],
    ['inrange', 'In range 70–180', m.tir],
    ['low', 'Low 54–69', m.tbr - m.tbrVeryLow],
    ['vlow', 'Very low <54', m.tbrVeryLow],
  ];
  return (
    <div className="rangebar-wrap">
      <div className="rangebar" role="img" aria-label="Time in ranges">
        {parts.map(([k, , v]) => <span key={k} className={k} style={{ flexGrow: Math.max(0, v), minHeight: v > 0 ? 6 : 0 }} />)}
      </div>
      <div className="rangebar-legend">
        {parts.map(([k, label, v]) => (
          <div key={k} className="small"><i className={k} /> {label} <strong>{pct(Math.max(0, v))}</strong></div>
        ))}
      </div>
    </div>
  );
}

function Agp({ agp }) {
  const data = agp.map((h) => ({
    hour: h.hour,
    outer: h.p5 == null ? null : [Math.round(h.p5), Math.round(h.p95)],
    inner: h.p25 == null ? null : [Math.round(h.p25), Math.round(h.p75)],
    median: h.p50 == null ? null : Math.round(h.p50),
  }));
  return (
    <div style={{ width: '100%', height: 230 }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="#e7f0ee" vertical={false} />
          <ReferenceArea y1={70} y2={180} fill="#0e9f8e" fillOpacity={0.07} />
          <XAxis dataKey="hour" type="number" domain={[0, 23]} ticks={[0, 3, 6, 9, 12, 15, 18, 21]} tickFormatter={(h) => `${h}:00`} tick={{ fontSize: 11, fill: '#5d7a76' }} />
          <YAxis domain={[40, 'auto']} tick={{ fontSize: 11, fill: '#5d7a76' }} />
          <Tooltip formatter={(v, n) => [Array.isArray(v) ? `${v[0]}–${v[1]}` : v, { outer: '5–95%', inner: '25–75%', median: 'Median' }[n] || n]} labelFormatter={(h) => `${h}:00`} />
          <Area dataKey="outer" stroke="none" fill="#9fd8cf" fillOpacity={0.45} connectNulls isAnimationActive={false} />
          <Area dataKey="inner" stroke="none" fill="#0e9f8e" fillOpacity={0.45} connectNulls isAnimationActive={false} />
          <Line dataKey="median" stroke="#0a7c6f" strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Daily({ daily }) {
  return (
    <div style={{ width: '100%', height: 200 }}>
      <ResponsiveContainer>
        <ComposedChart data={daily} margin={{ top: 8, right: 0, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="#e7f0ee" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} tick={{ fontSize: 10, fill: '#5d7a76' }} minTickGap={18} />
          <YAxis yAxisId="g" domain={[40, 'auto']} tick={{ fontSize: 11, fill: '#5d7a76' }} />
          <YAxis yAxisId="a" orientation="right" domain={[0, 100]} hide />
          <Tooltip formatter={(v, n) => (n === 'adherence' ? [`${v}%`, 'Doses taken'] : [`${v} mg/dL`, 'Average glucose'])} />
          <Bar yAxisId="a" dataKey="adherence" fill="#d3eee9" isAnimationActive={false} />
          <Line yAxisId="g" dataKey="mean" stroke="#0e9f8e" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A report to show or print for a doctor visit. */
export default function DoctorReport() {
  const [days, setDays] = useState(30);
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setR(null);
    api(`/api/ai/report?days=${days}`).then(setR).catch(setError);
  }, [days]);
  const m = r?.metrics;

  return (
    <main className="page report">
      <div className="no-print">
        <Link to="/today" className="link-btn">← Today</Link>
      </div>
      <div className="row" style={{ alignItems: 'center' }}>
        <h1 className="page-title grow">Doctor report</h1>
        <button className="btn small no-print" onClick={() => window.print()}>🖨️ Save PDF</button>
      </div>
      {r && (
        <p className="page-sub">
          {r.patient.name} · {r.patient.diabetesType === 'type1' ? 'Type 1' : 'Type 2'} diabetes · last {r.period.days} days
          ({new Date(r.period.from).toLocaleDateString()} – {new Date(r.period.to).toLocaleDateString()})
        </p>
      )}
      <div className="segmented no-print" style={{ marginBottom: 14 }}>
        {PERIODS.map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
      </div>
      {error && <div className="alert" role="alert">{error.message}</div>}
      {!r && !error && <div className="card empty">Building your report…</div>}

      {r && (
        <>
          <div className="card ai-summary">
            <div className="small muted">✨ AI summary</div>
            {r.summary.map((line) => <p key={line}>{line}</p>)}
          </div>

          {m && (
            <>
              <div className="kpi-grid">
                <Kpi label="Time in range" value={pct(m.tir)} goal="goal > 70%" ok={m.tir >= 0.7} />
                <Kpi label="Est. HbA1c (GMI)" value={`${m.gmi}%`} goal="goal < 7%" ok={m.gmi < 7} />
                <Kpi label="Average" value={`${Math.round(m.mean)}`} goal="mg/dL" />
                <Kpi label="Variability (CV)" value={`${m.cv}%`} goal="goal ≤ 36%" ok={m.cv <= 36} />
                <Kpi label="Time below 70" value={pct(m.tbr)} goal="goal < 4%" ok={m.tbr < 0.04} />
                <Kpi label="Doses taken" value={pct(r.adherence.rate)} goal={`${r.adherence.taken} of ${r.adherence.total}`} ok={r.adherence.rate == null ? null : r.adherence.rate >= 0.8} />
              </div>
              {r.previous && (
                <div className="small muted" style={{ margin: '-4px 0 10px' }}>
                  Previous {days} days: {pct(r.previous.tir)} in range, GMI {r.previous.gmi}%.
                </div>
              )}

              <h2 className="section-title">Time in ranges</h2>
              <div className="card"><RangeBar m={m} /><div className="small muted">{m.n} readings.</div></div>

              <h2 className="section-title">Glucose profile (AGP)</h2>
              <div className="card">
                <Agp agp={r.agp} />
                <div className="small muted">Every day folded onto one 24-hour clock. Line: median. Dark band: middle 50% of readings. Light band: 5th–95th percentile.</div>
              </div>
            </>
          )}

          <h2 className="section-title">Daily trend</h2>
          <div className="card">
            <Daily daily={r.daily} />
            <div className="small muted">Line: average glucose per day. Bars: share of doses taken.</div>
          </div>

          <h2 className="section-title">Medicines</h2>
          <div className="card">
            <table className="metric-table small">
              <thead><tr><th>Medicine</th><th>Taken</th><th>Late</th><th>Missed</th><th>Rate</th></tr></thead>
              <tbody>
                {r.adherence.medicines.map((x) => (
                  <tr key={x.name}><th>{x.name}</th><td>{x.taken}</td><td>{x.late}</td><td>{x.missed}</td><td className={x.rate < 0.8 ? 'weak' : ''}>{pct(x.rate)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="small muted" style={{ marginTop: 8 }}>
              By time of day: morning {pct(r.adherence.bySlot.morning)}, afternoon {pct(r.adherence.bySlot.afternoon)}, evening {pct(r.adherence.bySlot.evening)} taken.
            </div>
          </div>

          <h2 className="section-title">Unusual readings (anomaly detection)</h2>
          <div className="card">
            {r.anomalies.length === 0 ? <div className="small muted">No unusual readings in this period.</div> : (
              <table className="metric-table small">
                <thead><tr><th>When</th><th>Reading</th><th>Usual</th><th>Score</th></tr></thead>
                <tbody>
                  {r.anomalies.map((a) => (
                    <tr key={a.measuredAt}>
                      <th>{new Date(a.measuredAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}<div className="muted" style={{ fontWeight: 400 }}>{CONTEXT[a.context]}</div></th>
                      <td className={a.direction === 'low' ? 'weak' : 'warnc'}>{a.mgDl}</td>
                      <td>{a.typical}</td>
                      <td>{a.z > 0 ? '+' : ''}{a.z}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="small muted" style={{ marginTop: 8 }}>
              A robust z-score compares each reading with your usual readings at that time (median and MAD, so outliers can't hide themselves). Beyond ±3, or under 54 or over 300 mg/dL, is flagged.
            </div>
          </div>

          <div className="small muted" style={{ marginTop: 12 }}>
            Metrics follow the International Consensus on Time in Range (Battelino et al., 2019). GMI = 3.31 + 0.02392 × mean glucose (mg/dL).
            Generated by GlucoPal on {new Date(r.generatedAt).toLocaleString()}. A study project, not a diagnosis.
          </div>
        </>
      )}
    </main>
  );
}
