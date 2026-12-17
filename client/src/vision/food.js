// Meal recognition in the browser: the full MobileNet (with its ImageNet classifier, 1,000 classes)
// looks at a meal photo; the food classes are mapped to typical carbs. Loaded only on the meal screen.
import { PILL, foodsFromProbs, estimateCarbs, classifyPixels } from '@glucopal/ml/vision';
import { squareCanvas } from './pills.js';

let modelPromise = null;

/** Tests swap in { classify(source) → probs[1000] }. */
let testEngine = null;
export function __setFoodTestEngine(engine) { testEngine = engine; }

async function load() {
  const tf = await import('@tensorflow/tfjs');
  try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
  await tf.ready();
  const model = await tf.loadLayersModel(PILL.MODEL_PATH);
  return { classify: async (source) => classifyPixels(tf, model, tf.browser.fromPixels(squareCanvas(source, PILL.INPUT_SIZE))) };
}

export function getFoodEngine() {
  if (testEngine) return Promise.resolve(testEngine);
  if (!modelPromise) {
    modelPromise = load().catch((err) => {
      modelPromise = null;
      throw new Error(`Couldn't load the vision model (${err.message}). Run npm run vision-assets and reload.`);
    });
  }
  return modelPromise;
}

/** Photo → { foods: [{ name, carbs, prob, load }], carbs, foodMass }. */
export async function recognizeMeal(source) {
  const engine = await getFoodEngine();
  const probs = await engine.classify(source);
  const { foods, foodMass } = foodsFromProbs(probs);
  return { foods, carbs: estimateCarbs(foods), foodMass };
}
