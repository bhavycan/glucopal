import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SKIP_REASONS, amount, time } from '../format.js';

/** Bottom sheet: "Did you take it?" → Taken / Remind me in 15 min / Skipped → reason. */
export default function TakeDoseSheet({ dose, startOnSkip = false, onAnswer, onClose }) {
  const [step, setStep] = useState(startOnSkip ? 'reason' : 'main');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function answer(body) {
    setBusy(true);
    setError(null);
    try {
      await onAnswer(dose, body);
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  const canSnooze = ['pending', 'snoozed', 'unconfirmed'].includes(dose.status);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="sheet-title">{step === 'main' ? `Did you take ${dose.medicine.name}?` : 'Why was it skipped?'}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{time(dose.scheduledAt)} · {amount(dose.medicine)}</p>
        {error && <div className="alert" role="alert">{error}</div>}
        {step === 'main' ? (
          <div className="stack">
            <button className="btn block" disabled={busy} onClick={() => answer({ action: 'taken' })}>Taken</button>
            {dose.medicine.form !== 'insulin' && (
              <Link className="btn block light" to={`/scan?dose=${dose.id}`}>📷 Scan pill to confirm</Link>
            )}
            {canSnooze && <button className="btn block ghost" disabled={busy} onClick={() => answer({ action: 'snooze' })}>Remind me in 15 min</button>}
            <button className="btn block danger" disabled={busy} onClick={() => setStep('reason')}>Skipped</button>
          </div>
        ) : (
          <>
            <p className="small muted">This helps GlucoPal learn what gets in the way.</p>
            <div className="reason-grid">
              {SKIP_REASONS.map(([value, label]) => (
                <button key={value} className="btn light" disabled={busy} onClick={() => answer({ action: 'skipped', reason: value })}>{label}</button>
              ))}
            </div>
          </>
        )}
        <button className="link-btn" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
