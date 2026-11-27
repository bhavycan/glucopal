import { describe, it, expect } from 'vitest';
import { dayRows, kmeans, habitProfiles } from '../src/habits.js';

/** `n` consecutive days from 2026-03-02; even days are busy (stress 5, 5 h sleep, 1 of 2 doses missed). */
export function habitHistory(n = 16, startDay = 2) {
  const doses = [];
  const checkins = [];
  let id = 0;
  for (let d = 0; d < n; d++) {
    const date = new Date(Date.UTC(2026, 2, startDay + d)).toISOString().slice(0, 10);
    const busy = d % 2 === 0;
    doses.push({ id: ++id, medicineId: 1, scheduledAt: `${date}T08:00:00.000Z`, status: 'taken', respondedAt: `${date}T08:05:00.000Z` });
    doses.push({ id: ++id, medicineId: 1, scheduledAt: `${date}T21:00:00.000Z`, status: busy ? 'skipped' : 'taken', respondedAt: `${date}T21:05:00.000Z` });
    checkins.push({ date, answers: { stress: busy ? 5 : 1, sleep_hours: busy ? 5 : 8, exercise_minutes: 0 } });
  }
  return {
    user: { diabetesType: 'type2', timezone: 'UTC' },
    medicines: [{ id: 1, name: 'Metformin', form: 'tablet', times: ['08:00', '21:00'] }],
    doses, checkins, glucose: [], micro: [],
  };
}

describe('dayRows', () => {
  it('summarises each day with its miss rate and check-in answers', () => {
    const rows = dayRows(habitHistory(4));
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({ date: '2026-03-02', x: [0.5, null, 5, 5, 0, 0] });
    expect(rows[1].x[0]).toBe(0);
    expect(rows.map((r) => r.x[5])).toEqual([0, 0, 0, 0]); // Mon–Thu: not Friday/Saturday
  });
});

describe('kmeans', () => {
  it('finds two obvious groups, the same way every time', () => {
    const X = [[0, 0], [0.1, 0], [0, 0.2], [5, 5], [5.1, 4.9], [4.8, 5.2]];
    const a = kmeans(X, 2, { seed: 3 });
    expect(new Set(a.labels.slice(0, 3)).size).toBe(1);
    expect(new Set(a.labels.slice(3)).size).toBe(1);
    expect(a.labels[0]).not.toBe(a.labels[3]);
    expect(kmeans(X, 2, { seed: 3 })).toEqual(a);
  });
});

describe('habitProfiles', () => {
  it('groups days into named habit profiles and spots the risky one', () => {
    const r = habitProfiles(habitHistory(16), { k: 2 });
    expect(r.k).toBe(2);
    const busy = r.profiles.find((p) => p.name === 'Busy, short-sleep days');
    const routine = r.profiles.find((p) => p.name === 'Routine days');
    expect(busy).toMatchObject({ days: 8, share: 0.5, missRate: 0.5 });
    expect(busy.means).toMatchObject({ stress: 5, sleepHours: 5 });
    expect(routine).toMatchObject({ days: 8, missRate: 0 });
    expect(r.insight).toEqual({
      title: 'On your "Busy, short-sleep days" you miss more doses',
      body: '50% missed on those days vs 25% overall.',
    });
  });

  it('needs two weeks of days', () => {
    expect(habitProfiles(habitHistory(13))).toBeNull();
  });

  it('gives no insight when every profile misses doses at the same rate', () => {
    const h = habitHistory(16);
    h.doses.forEach((d) => { d.status = 'taken'; });
    expect(habitProfiles(h, { k: 2 }).insight).toBeNull();
  });
});

describe('habit profile names', () => {
  it('never calls a busy, short-sleep group "Routine" when busy days split into two groups', () => {
    const r = habitProfiles(habitHistory(16, 3), { k: 3 });
    for (const p of r.profiles) {
      if (p.means.stress === 5) expect(p.name).toMatch(/^Busy/);
      else expect(p.name).not.toMatch(/^Busy/);
    }
    expect(new Set(r.profiles.map((p) => p.name)).size).toBe(r.profiles.length);
  });
});
