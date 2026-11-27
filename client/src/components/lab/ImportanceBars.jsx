const pretty = (s) => s.replace(/_/g, ' ');

/** Horizontal bars for signed values (feature importance or learned weights). */
export default function ImportanceBars({ items, limit = 8, signed = false, format = (v) => v.toFixed(3) }) {
  const shown = items.slice(0, limit);
  const max = Math.max(1e-9, ...shown.map((i) => Math.abs(i.value)));
  return (
    <div className="importance">
      {shown.map((it) => (
        <div key={it.label} className="importance-row">
          <span className="small">{pretty(it.label)}</span>
          <div className="signed-track">
            {signed && <div className="zero" />}
            <div
              className={`signed-fill ${it.value < 0 ? 'neg' : 'pos'}`}
              style={signed
                ? { width: `${(50 * Math.abs(it.value)) / max}%`, left: it.value < 0 ? `${50 - (50 * Math.abs(it.value)) / max}%` : '50%' }
                : { width: `${(100 * Math.max(0, it.value)) / max}%`, left: 0 }}
            />
          </div>
          <span className="small muted">{format(it.value)}</span>
        </div>
      ))}
    </div>
  );
}
