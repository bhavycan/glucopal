const FACES = ['😣', '🙁', '😐', '🙂', '😄'];

/** Renders one question from the server's question bank. */
export default function QuestionField({ question: q, value, onChange, error }) {
  return (
    <div className={`field${error ? ' error' : ''}`} role="group" aria-label={q.text}>
      <span>{q.text}</span>
      {q.kind === 'scale5' && (
        <>
          <div className="segmented">
            {[1, 2, 3, 4, 5].map((n) => (
              <button type="button" key={n} aria-pressed={value === n} aria-label={`${n} of 5`} onClick={() => onChange(n)}>
                {q.id === 'mood' ? FACES[n - 1] : n}
              </button>
            ))}
          </div>
          {q.labels && <div className="row small muted" style={{ justifyContent: 'space-between', marginTop: 4 }}><span>{q.labels[0]}</span><span>{q.labels[1]}</span></div>}
        </>
      )}
      {q.kind === 'yesno' && (
        <div className="segmented">
          {[[true, 'Yes'], [false, 'No']].map(([v, l]) => (
            <button type="button" key={l} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
          ))}
        </div>
      )}
      {q.kind === 'choice' && (
        <div className="segmented">
          {q.options.map((o) => (
            <button type="button" key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
          ))}
        </div>
      )}
      {q.kind === 'number' && (
        <div className="row">
          <button type="button" className="btn light small" aria-label={`Less ${q.text}`} onClick={() => onChange(Math.max(q.min, (value ?? q.min) - (q.max > 50 ? 10 : 1)))}>−</button>
          <input
            className="input" style={{ textAlign: 'center' }} inputMode="decimal" aria-label={q.text}
            value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          <button type="button" className="btn light small" aria-label={`More ${q.text}`} onClick={() => onChange(Math.min(q.max, (value ?? q.min) + (q.max > 50 ? 10 : 1)))}>+</button>
          {q.unit && <span className="muted small">{q.unit}</span>}
        </div>
      )}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}
