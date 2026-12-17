// Meal recognition: the full MobileNet (with its ImageNet classifier) looks at a meal photo, and the
// food classes it knows are mapped to a typical carbohydrate amount. Browser and Node safe.
// ImageNet class index → [name, grams of carbs per typical serving, glycaemic load hint].
export const FOOD_CLASSES = {
  924: ['Guacamole', 12, 'low'],
  925: ['Clear soup', 8, 'low'],
  926: ['Hot pot', 30, 'medium'],
  927: ['Trifle', 45, 'high'],
  928: ['Ice cream', 30, 'high'],
  929: ['Ice lolly', 20, 'high'],
  930: ['French bread', 45, 'high'],
  931: ['Bagel', 50, 'high'],
  932: ['Pretzel', 45, 'high'],
  933: ['Cheeseburger', 45, 'medium'],
  934: ['Hot dog', 30, 'medium'],
  935: ['Mashed potato', 35, 'high'],
  936: ['Cabbage', 6, 'low'],
  937: ['Broccoli', 6, 'low'],
  938: ['Cauliflower', 5, 'low'],
  939: ['Zucchini', 4, 'low'],
  940: ['Spaghetti squash', 10, 'low'],
  941: ['Acorn squash', 15, 'low'],
  942: ['Butternut squash', 16, 'low'],
  943: ['Cucumber', 4, 'low'],
  944: ['Artichoke', 13, 'low'],
  945: ['Bell pepper', 6, 'low'],
  947: ['Mushroom', 3, 'low'],
  948: ['Apple', 25, 'medium'],
  949: ['Strawberries', 12, 'low'],
  950: ['Orange', 15, 'medium'],
  951: ['Lemon', 5, 'low'],
  952: ['Fig', 20, 'medium'],
  953: ['Pineapple', 22, 'medium'],
  954: ['Banana', 27, 'medium'],
  955: ['Jackfruit', 38, 'medium'],
  956: ['Custard apple', 35, 'medium'],
  957: ['Pomegranate', 30, 'medium'],
  959: ['Pasta carbonara', 60, 'high'],
  960: ['Chocolate sauce', 25, 'high'],
  961: ['Dough / bread', 45, 'high'],
  962: ['Meat loaf', 10, 'low'],
  963: ['Pizza', 70, 'high'],
  964: ['Pot pie', 40, 'medium'],
  965: ['Burrito', 60, 'high'],
  967: ['Espresso', 1, 'low'],
  969: ['Eggnog', 20, 'medium'],
};

/** Softmax output over 1000 ImageNet classes → foods in the photo, best first. */
export function foodsFromProbs(probs, { minProb = 0.04, top = 3 } = {}) {
  const foods = Object.entries(FOOD_CLASSES)
    .map(([i, [name, carbs, load]]) => ({ classIndex: Number(i), name, carbs, load, prob: probs[Number(i)] || 0 }))
    .filter((f) => f.prob >= minProb)
    .sort((a, b) => b.prob - a.prob)
    .slice(0, top);
  const foodMass = Object.keys(FOOD_CLASSES).reduce((s, i) => s + (probs[Number(i)] || 0), 0);
  return { foods, foodMass };
}

/**
 * Carb estimate: the most likely food's typical serving, unless a close second suggests a mixed
 * plate, in which case the two are blended by probability.
 */
export function estimateCarbs(foods) {
  if (!foods.length) return null;
  const [a, b] = foods;
  if (b && b.prob > a.prob * 0.6) {
    const w = a.prob + b.prob;
    return Math.round((a.carbs * a.prob + b.carbs * b.prob) / w);
  }
  return a.carbs;
}

/** Full MobileNet softmax for one image (H×W×3, 0–255). Disposes `pixels`. */
export function classifyPixels(tf, model, pixels, size = 224) {
  const probs = tf.tidy(() => {
    const x = tf.image.resizeBilinear(pixels.toFloat(), [size, size]).div(127.5).sub(1).expandDims(0);
    return model.predict(x).dataSync();
  });
  pixels.dispose();
  return Array.from(probs);
}
