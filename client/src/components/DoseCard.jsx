import { STATUS_LABEL, amount, time, isDue } from '../format.js';
import { PillIcon } from './Icons.jsx';
import RiskBadge from './RiskBadge.jsx';

const OPEN = ['pending', 'snoozed', 'unconfirmed'];

export default function DoseCard({ dose, riskLevel, onAnswer }) {
  const due = isDue(dose);
  const label = due ? 'Due now' : STATUS_LABEL[dose.status];
  const open = OPEN.includes(dose.status);
  return (
    <div className="card dose-card" data-testid="dose-card" data-status={dose.status}>
      <div className="row">
        <div className={`dose-icon ${dose.medicine.form}`}><PillIcon /></div>
        <div className="grow">
          <div className="row" style={{ gap: 8 }}>
            <strong className="grow">{dose.medicine.name}</strong>
            <span className={`chip ${due ? 'snoozed' : dose.status}`}>{label}</span>
          </div>
          <div className="muted small">{time(dose.scheduledAt)} · {amount(dose.medicine)}</div>
          {open && <div style={{ marginTop: 4 }}><RiskBadge level={riskLevel} /></div>}
          {dose.status === 'skipped' && dose.skipReason && <div className="muted small">Reason: {dose.skipReason.replace('_', ' ')}</div>}
          {dose.confirmedByScan && <div className="muted small">Confirmed by pill scan</div>}
        </div>
      </div>
      <button
        className={`btn small block ${open && due ? '' : 'ghost'}`}
        style={{ marginTop: 12 }}
        onClick={() => onAnswer(dose)}
        aria-label={`Did you take ${dose.medicine.name} at ${time(dose.scheduledAt)}?`}
      >
        {open ? 'Did you take it?' : 'Change answer'}
      </button>
    </div>
  );
}
