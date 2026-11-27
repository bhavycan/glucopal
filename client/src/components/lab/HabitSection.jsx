import Explainer from './Explainer.jsx';

const pct = (v) => `${Math.round(v * 100)}%`;
const round = (v) => Math.round(v * 10) / 10;

function detail(p) {
  const parts = [`${pct(p.share)} of days`, `${pct(p.missRate)} of doses missed`];
  if (p.means.stress != null) parts.push(`stress ${round(p.means.stress)}/5`);
  if (p.means.sleepHours != null) parts.push(`${round(p.means.sleepHours)} h sleep`);
  if (p.means.exerciseMin >= 10) parts.push(`${Math.round(p.means.exerciseMin)} min exercise`);
  return parts.join(' · ');
}

/** Unsupervised learning: k-means groups your days, then we compare missed doses per group. */
export default function HabitSection({ habits }) {
  return (
    <section className="lab-section">
      <h2 className="section-title">Habit profiles (k-means clustering)</h2>
      <Explainer>
        Unsupervised learning: nobody labels your days. k-means groups days that look alike (stress, sleep, exercise, weekend)
        and GlucoPal then compares how often doses were missed in each group.
      </Explainer>
      {!habits ? (
        <div className="card small">Habit profiles appear after 14 days of answered doses.</div>
      ) : (
        <div className="card">
          {habits.profiles.map((p) => (
            <div key={p.name} style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
              <strong>{p.name}</strong>
              <div className="small muted">{detail(p)}</div>
            </div>
          ))}
          {habits.insight && (
            <p className="small" style={{ marginTop: 10 }}><strong>{habits.insight.title}.</strong> <span>{habits.insight.body}</span></p>
          )}
        </div>
      )}
    </section>
  );
}
