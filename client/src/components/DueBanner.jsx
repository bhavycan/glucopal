import { useEffect, useState } from 'react';
import { api } from '../api.js';

/** In-app reminder for when push notifications are off or unsupported. Polls every minute. */
export default function DueBanner({ onAnswer, refreshKey }) {
  const [due, setDue] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => api('/api/doses/due').then((d) => alive && setDue(d || [])).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [refreshKey]);
  if (!due.length) return null;
  const first = due[0];
  return (
    <div className="banner" role="status">
      <span className="grow">
        Time for {first.medicine.name}{due.length > 1 ? ` (+${due.length - 1} more)` : ''}. Did you take it?
      </span>
      <button className="btn small" onClick={() => onAnswer(first)}>Answer</button>
    </div>
  );
}
