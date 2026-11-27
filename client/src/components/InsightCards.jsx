import { PERSONAL_MIN_DAYS } from '../format.js';

/** Up to 3 plain-language insights from the user's own data. */
export default function InsightCards({ insights }) {
  if (!insights?.length) return null;
  return (
    <section aria-label="Insights">
      {insights.slice(0, 3).map((i) => (
        <div key={i.id} className={`card insight ${i.tone || ''}`}>
          <strong>{i.title}</strong>
          {i.body && <div className="small muted">{i.body}</div>}
        </div>
      ))}
    </section>
  );
}

export function ColdStartBanner({ daysOfData, modelMissing = false }) {
  const day = Math.min(Math.max(daysOfData, 0), PERSONAL_MIN_DAYS);
  return (
    <div className="notice small">
      <strong>Learning your routine (day {day} of {PERSONAL_MIN_DAYS})</strong><br />
      {modelMissing
        ? 'No AI model is installed yet, so only the safety rules are checking your day.'
        : 'Until then, predictions come from a general model trained on many patients.'} Keep answering "Did you take it?" to make it yours.
    </div>
  );
}
