/*
 * Pima Indians Diabetes dataset (National Institute of Diabetes and Digestive and Kidney Diseases, via UCI).
 * 768 women, 8 clinical measurements, outcome = diabetes diagnosis within 5 years. Used as a classic
 * logistic-regression warm-up in AI Lab.
 */
export const PIMA_FEATURES = ['Pregnancies', 'Glucose', 'BloodPressure', 'SkinThickness', 'Insulin', 'BMI', 'DiabetesPedigreeFunction', 'Age'];

export function parsePima(text) {
  const X = [];
  const y = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(',').map((c) => c.trim());
    if (cells.length < 9) continue;
    const nums = cells.slice(0, 9).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) continue; // header or bad row
    X.push(nums.slice(0, 8));
    y.push(nums[8] ? 1 : 0);
  }
  return { X, y, featureNames: PIMA_FEATURES };
}
