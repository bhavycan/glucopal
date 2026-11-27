/** Side-by-side scores (0–1). An optional baseline draws a dashed line every bar must beat. */
export default function CompareBars({ items, baseline, format = (v) => v.toFixed(2) }) {
  return (
    <div className="compare">
      {items.map((it) => (
        <div key={it.label} className={`compare-row ${it.highlight ? 'chosen' : ''}`}>
          <span className="small">{it.label}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, it.value ?? 0)) * 100}%` }} />
            {baseline && <div className="baseline" style={{ left: `${baseline.value * 100}%` }} title={baseline.label} />}
          </div>
          <strong className="small">{it.value == null ? '–' : format(it.value)}</strong>
        </div>
      ))}
      {baseline && <div className="small muted">Dashed line: {baseline.label} ({format(baseline.value)})</div>}
    </div>
  );
}
