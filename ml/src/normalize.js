/** Per-feature z-score parameters (std 0 → 1 so constant features stay 0). */
export function fitNormalizer(X) {
  const d = X[0]?.length || 0;
  const mean = Array(d).fill(0);
  const std = Array(d).fill(0);
  for (const row of X) row.forEach((v, j) => { mean[j] += v / X.length; });
  for (const row of X) row.forEach((v, j) => { std[j] += (v - mean[j]) ** 2 / X.length; });
  return { mean, std: std.map((s) => (Math.sqrt(s) > 1e-9 ? Math.sqrt(s) : 1)) };
}

export function applyNormalizer({ mean, std }, X) {
  return X.map((row) => row.map((v, j) => (v - mean[j]) / std[j]));
}
