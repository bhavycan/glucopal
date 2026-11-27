// Habit profiles: unsupervised learning (k-means clustering) groups a person's days by how they
// lived them (stress, sleep, exercise, weekend), then compares how often doses were missed in each
// group. No labels are needed: the groups come from the data itself.
import { LABELLED, MISSED, local } from './history.js';
import { mulberry32 } from './sim/random.js';

export const HABIT_MIN_DAYS = 14;
const COLS = ['missRate', 'meanGlucose', 'stress', 'sleepHours', 'exerciseMin', 'isWeekend'];
const CLUSTER_ON = [2, 3, 4, 5]; // lifestyle only; miss rate is what we compare afterwards

/** One row per local day with answered doses: x = [missRate, meanGlucose|null, stress, sleepHours, exerciseMin, isWeekend]. */
export function dayRows(history) {
  const tz = history.user.timezone;
  const days = new Map();
  const day = (date, weekday) => {
    if (!days.has(date)) days.set(date, { n: 0, missed: 0, glucose: [], weekday });
    return days.get(date);
  };
  for (const d of history.doses) {
    if (!LABELLED.has(d.status)) continue;
    const l = local(d.scheduledAt, tz);
    const g = day(l.toISODate(), l.weekday);
    g.n += 1;
    if (MISSED.has(d.status)) g.missed += 1;
  }
  for (const r of history.glucose || []) {
    const g = days.get(local(r.measuredAt, tz).toISODate());
    if (g) g.glucose.push(r.mgDl);
  }
  const answers = new Map((history.checkins || []).map((c) => [c.date, c.answers || {}]));
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, g]) => {
    const a = answers.get(date) || {};
    return {
      date,
      x: [
        g.missed / g.n,
        g.glucose.length ? g.glucose.reduce((s, v) => s + v, 0) / g.glucose.length : null,
        num(a.stress), num(a.sleep_hours), num(a.exercise_minutes),
        g.weekday === 5 || g.weekday === 6 ? 1 : 0,
      ],
    };
  });
}

const dist2 = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);

/** k-means with k-means++ starting points (seeded, so the same data always gives the same groups). */
export function kmeans(X, k, { seed = 1, iters = 50 } = {}) {
  const rng = mulberry32(seed);
  const centroids = [X[Math.floor(rng() * X.length)].slice()];
  while (centroids.length < k) {
    const d = X.map((x) => Math.min(...centroids.map((c) => dist2(x, c))));
    const total = d.reduce((s, v) => s + v, 0);
    let r = rng() * total;
    let pick = d.findIndex((v) => (r -= v) <= 0);
    if (pick < 0 || total === 0) pick = Math.floor(rng() * X.length);
    centroids.push(X[pick].slice());
  }
  let labels = X.map(() => 0);
  for (let it = 0; it < iters; it++) {
    const next = X.map((x) => centroids.reduce((best, c, j) => (dist2(x, c) < dist2(x, centroids[best]) ? j : best), 0));
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const members = X.filter((_, i) => labels[i] === j);
      if (members.length) centroids[j] = members[0].map((_, c) => members.reduce((s, m) => s + m[c], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  return { centroids, labels };
}

const mean = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const pct = (v) => `${Math.round(v * 100)}%`;

/**
 * Name each profile from its averages: busy (more stress, less sleep than usual), active (more
 * exercise), otherwise routine; weekend groups say so. Names are unique.
 */
function nameProfiles(profiles, overall) {
  const sd = (key) => Math.sqrt(mean(profiles.map((p) => (p.means[key] - overall[key]) ** 2))) || 1;
  const busyScore = (p) => (p.means.stress - overall.stress) / sd('stress') - (p.means.sleepHours - overall.sleepHours) / sd('sleepHours');
  const activeScore = (p) => (p.means.exerciseMin - overall.exerciseMin) / sd('exerciseMin');
  const used = new Map();
  for (const p of profiles) {
    const weekend = p.means.weekendShare >= 0.6;
    let name = weekend ? 'Weekend days' : 'Routine days';
    if (busyScore(p) > 0.5) name = weekend ? 'Busy weekend days' : 'Busy, short-sleep days';
    else if (activeScore(p) > 0.5) name = weekend ? 'Active weekend days' : 'Active days';
    const n = (used.get(name) || 0) + 1;
    used.set(name, n);
    p.name = n > 1 ? `${name} ${n}` : name;
  }
}

/**
 * Cluster the user's days into `k` habit profiles. Null with fewer than 14 days.
 * Returns { k, profiles: [{ name, days, share, missRate, means }], insight: { title, body } | null }.
 */
export function habitProfiles(history, { k = 3, seed = 1 } = {}) {
  const rows = dayRows(history);
  if (rows.length < HABIT_MIN_DAYS) return null;
  // Fill gaps with the column average, then z-score so no column dominates the distances.
  const cols = COLS.map((_, c) => {
    const vals = rows.map((r) => r.x[c]).filter((v) => v != null);
    const m = mean(vals) ?? 0;
    const filled = rows.map((r) => r.x[c] ?? m);
    const s = Math.sqrt(mean(filled.map((v) => (v - m) ** 2))) || 1;
    return { filled, m, s };
  });
  const X = rows.map((_, i) => CLUSTER_ON.map((c) => (cols[c].filled[i] - cols[c].m) / cols[c].s));
  const kk = Math.min(k, rows.length);
  const { labels } = kmeans(X, kk, { seed });

  const col = (c, idx) => mean(idx.map((i) => cols[c].filled[i]));
  const all = rows.map((_, i) => i);
  const summary = (idx) => ({
    stress: col(2, idx), sleepHours: col(3, idx), exerciseMin: col(4, idx), weekendShare: col(5, idx),
    meanGlucose: rows.some((r) => r.x[1] != null) ? col(1, idx) : null,
  });
  const profiles = [...new Set(labels)].sort().map((j) => {
    const idx = all.filter((i) => labels[i] === j);
    return { name: '', days: idx.length, share: idx.length / rows.length, missRate: col(0, idx), means: summary(idx) };
  });
  const overall = summary(all);
  nameProfiles(profiles, overall);
  profiles.sort((a, b) => b.days - a.days);

  const overallMiss = col(0, all);
  const worst = profiles.reduce((a, b) => (b.missRate > a.missRate ? b : a));
  const insight = worst.days >= 4 && overallMiss > 0 && worst.missRate >= 1.5 * overallMiss
    ? { title: `On your "${worst.name}" you miss more doses`, body: `${pct(worst.missRate)} missed on those days vs ${pct(overallMiss)} overall.` }
    : null;
  return { k: kk, profiles, insight };
}
