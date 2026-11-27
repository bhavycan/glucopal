import { localDate } from '../format.js';

const ORDER = ['skipped', 'unconfirmed', 'taken_late', 'taken', 'snoozed', 'pending'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A day's colour comes from its worst dose. */
export function dayStatus(statuses) {
  if (!statuses.length) return 'none';
  return ORDER.find((s) => statuses.includes(s)) || 'none';
}

export default function AdherenceCalendar({ doses, from, to }) {
  const byDay = new Map();
  for (const d of doses) {
    const key = localDate(new Date(d.scheduledAt));
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(d.status);
  }
  const days = [];
  for (let d = new Date(`${from}T00:00`); localDate(d) <= to; d.setDate(d.getDate() + 1)) days.push(new Date(d));
  const lead = days.length ? (days[0].getDay() + 6) % 7 : 0; // Monday-first grid

  return (
    <div>
      <div className="cal">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => <div key={i} className="cal-head">{l}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
        {days.map((day) => {
          const key = localDate(day);
          const statuses = byDay.get(key) || [];
          const status = dayStatus(statuses);
          const taken = statuses.filter((s) => s === 'taken' || s === 'taken_late').length;
          const label = `${DAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}: ${statuses.length ? `${taken} of ${statuses.length} taken` : 'no doses'}`;
          return (
            <div key={key} data-testid="cal-day" className={`cal-day ${status}`} title={label} aria-label={label} role="img">
              {day.getDate()}
            </div>
          );
        })}
      </div>
      <div className="cal-legend small muted">
        <span><i className="cal-dot taken" />All taken</span>
        <span><i className="cal-dot taken_late" />Late</span>
        <span><i className="cal-dot skipped" />Skipped</span>
        <span><i className="cal-dot unconfirmed" />Not answered</span>
      </div>
    </div>
  );
}
