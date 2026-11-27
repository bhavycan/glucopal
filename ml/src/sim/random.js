/** Small, fast, seedable PRNG (mulberry32). Returns () => number in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helpers bound to one RNG. */
export function tools(rng) {
  const normal = (mean = 0, sd = 1) => {
    const u = Math.max(rng(), 1e-12);
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  return {
    rng,
    chance: (p) => rng() < p,
    normal,
    between: (lo, hi) => lo + (hi - lo) * rng(),
    pick: (xs) => xs[Math.floor(rng() * xs.length)],
    clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  };
}
