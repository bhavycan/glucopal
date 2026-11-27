export default function Field({ label, error, children }) {
  return (
    <label className={`field${error ? ' error' : ''}`}>
      <span>{label}</span>
      {children}
      {error && <div className="field-error">{error}</div>}
    </label>
  );
}
