import { mulberry32 } from './sim/random.js';

/**
 * Permutation importance: how much the score drops when one feature's column is shuffled.
 * A big drop means the model relies on that feature.
 */
export function permutationImportance(scoreFn, X, y, featureNames, { repeats = 3, seed = 1 } = {}) {
  const base = scoreFn(X, y);
  const rng = mulberry32(seed);
  return featureNames
    .map((feature, j) => {
      let total = 0;
      for (let r = 0; r < repeats; r++) {
        const col = X.map((row) => row[j]);
        for (let i = col.length - 1; i > 0; i--) {
          const k = Math.floor(rng() * (i + 1));
          [col[i], col[k]] = [col[k], col[i]];
        }
        total += base - scoreFn(X.map((row, i) => row.map((v, jj) => (jj === j ? col[i] : v))), y);
      }
      return { feature, drop: total / repeats };
    })
    .sort((a, b) => b.drop - a.drop);
}
