const TEXT = { high: 'Higher risk of missing', medium: 'Some risk' };

/** Shown on a pending dose when the AI thinks it may be missed. */
export default function RiskBadge({ level }) {
  if (!TEXT[level]) return null;
  return <span className={`chip risk-${level}`} title="Predicted by your GlucoPal model">{TEXT[level]}</span>;
}
