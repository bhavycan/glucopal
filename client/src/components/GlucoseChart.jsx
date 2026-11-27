import { CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const LOW = 70;
const HIGH = 180;

export default function GlucoseChart({ readings }) {
  if (!readings.length) return <div className="empty">No glucose readings yet. Add one in your check-in.</div>;
  const data = readings.map((r) => ({ t: new Date(r.measuredAt).getTime(), mgDl: r.mgDl, context: r.context }));
  const inRange = data.filter((d) => d.mgDl >= LOW && d.mgDl <= HIGH).length;
  const lows = data.filter((d) => d.mgDl < LOW).length;
  const highs = data.filter((d) => d.mgDl > HIGH).length;
  const pct = (n) => Math.round((100 * n) / data.length);
  return (
    <div>
      <div className="stat-row">
        <div><strong>{pct(inRange)}%</strong><span>in range</span></div>
        <div><strong className="hi">{pct(highs)}%</strong><span>high</span></div>
        <div><strong className="lo">{pct(lows)}%</strong><span>low</span></div>
      </div>
      <div style={{ width: '100%', height: 220 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="#e7f0ee" vertical={false} />
            <ReferenceArea y1={LOW} y2={HIGH} fill="#0e9f8e" fillOpacity={0.08} />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tick={{ fontSize: 11, fill: '#5d7a76' }}
              tickFormatter={(t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' })} />
            <YAxis domain={[40, 'auto']} tick={{ fontSize: 11, fill: '#5d7a76' }} />
            <Tooltip labelFormatter={(t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
              formatter={(v) => [`${v} mg/dL`, 'Glucose']} />
            <Line dataKey="mgDl" stroke="#0e9f8e" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="small muted" style={{ margin: '4px 0 0' }}>Shaded band: target range {LOW}–{HIGH} mg/dL.</p>
    </div>
  );
}
