const pct = (v) => `${Math.round((v || 0) * 100)}%`;

/** Recall per class for each candidate model; a weak recall on an important class is highlighted. */
export default function MetricTable({ candidates, classes, chosen, important, weakBelow = 0.5 }) {
  const names = Object.keys(candidates || {});
  return (
    <table className="metric-table small">
      <thead>
        <tr><th>Model</th>{classes.map((c) => <th key={c.key}>Recall: {c.label}</th>)}</tr>
      </thead>
      <tbody>
        {names.map((name) => (
          <tr key={name} className={name === chosen ? 'chosen' : ''}>
            <th>{name.toUpperCase()}{name === chosen ? ' ✓' : ''}</th>
            {classes.map((c, i) => {
              const r = candidates[name].perClass?.[i]?.recall;
              const weak = c.key === important && r < weakBelow;
              return <td key={c.key} data-testid={`recall-${name}-${c.key}`} className={weak ? 'weak' : ''}>{pct(r)}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
