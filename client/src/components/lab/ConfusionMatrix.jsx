/** Rows: what really happened. Columns: what the model predicted. The diagonal is correct. */
export default function ConfusionMatrix({ cm, labels }) {
  if (!cm?.length) return null;
  const max = Math.max(1, ...cm.flat());
  return (
    <table className="cm small">
      <thead>
        <tr><th>Actual ↓ / Predicted →</th>{labels.map((l) => <th key={l}>{l}</th>)}</tr>
      </thead>
      <tbody>
        {cm.map((row, i) => (
          <tr key={labels[i]}>
            <th>{labels[i]}</th>
            {row.map((v, j) => (
              <td key={j} className={i === j ? 'diag' : ''} style={{ '--a': (v / max).toFixed(2) }}>{v.toLocaleString()}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
