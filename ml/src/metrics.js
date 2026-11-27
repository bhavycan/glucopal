/** Rows = true class, columns = predicted class. */
export function confusionMatrix(yTrue, yPred, k) {
  const cm = Array.from({ length: k }, () => Array(k).fill(0));
  for (let i = 0; i < yTrue.length; i++) cm[yTrue[i]][yPred[i]] += 1;
  return cm;
}

export function perClass(cm) {
  return cm.map((row, c) => {
    const tp = row[c];
    const support = row.reduce((a, b) => a + b, 0);
    const predicted = cm.reduce((s, r) => s + r[c], 0);
    const precision = predicted ? tp / predicted : 0;
    const recall = support ? tp / support : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { precision, recall, f1, support };
  });
}

export function accuracy(cm) {
  const total = cm.flat().reduce((a, b) => a + b, 0);
  return total ? cm.reduce((s, r, i) => s + r[i], 0) / total : 0;
}

/** Mean F1 over classes that appear in the truth. */
export function macroF1(cm) {
  const pcs = perClass(cm).filter((p) => p.support > 0);
  return pcs.length ? pcs.reduce((s, p) => s + p.f1, 0) / pcs.length : 0;
}

/** Area under the ROC curve via the rank (Mann–Whitney) formulation; ties count half. */
export function rocAuc(yTrue, scores) {
  const pos = [];
  const neg = [];
  yTrue.forEach((y, i) => (y ? pos : neg).push(scores[i]));
  if (!pos.length || !neg.length) return 0.5;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}
