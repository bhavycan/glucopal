/** Time-ordered split: oldest rows train, newest rows test. No shuffling across the boundary. */
export function chronoSplit(n, { train = 0.7, val = 0.15 } = {}) {
  const a = Math.round(n * train);
  const b = Math.round(n * (train + val));
  const range = (s, e) => Array.from({ length: Math.max(0, e - s) }, (_, i) => s + i);
  return { train: range(0, a), val: range(a, b), test: range(b, n) };
}

export const pick = (arr, idx) => idx.map((i) => arr[i]);

/** Merge rows from several histories into one time-ordered set (by meta time). */
export function combineRows(list, timeKey = (m) => m.scheduledAt || m.at) {
  const all = [];
  for (const r of list) {
    r.y.forEach((y, i) => all.push({ x: r.X[i], seq: r.seq?.[i], y, meta: r.meta[i] }));
  }
  all.sort((a, b) => (timeKey(a.meta) < timeKey(b.meta) ? -1 : timeKey(a.meta) > timeKey(b.meta) ? 1 : 0));
  const out = { X: all.map((a) => a.x), y: all.map((a) => a.y), meta: all.map((a) => a.meta) };
  if (list.some((r) => r.seq)) out.seq = all.map((a) => a.seq);
  return out;
}
