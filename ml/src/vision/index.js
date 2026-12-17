// Pill recognition maths, shared by the browser and Node. Never import node:* modules here.
export { PILL } from './constants.js';
export { l2normalize, cosine, trainPillHead, classifyEmbedding, holdoutAccuracy } from './pillHead.js';
export { truncate, loadExtractor, embedPixels } from './extractor.js';
export { FOOD_CLASSES, foodsFromProbs, estimateCarbs, classifyPixels } from './food.js';
