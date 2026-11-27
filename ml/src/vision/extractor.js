import { PILL } from './constants.js';
import { l2normalize } from './pillHead.js';

/** Cut MobileNet before its ImageNet classifier: what is left turns a photo into features. */
export function truncate(tf, model) {
  return tf.model({ inputs: model.inputs, outputs: model.getLayer(PILL.CUT_LAYER).output });
}

/** Load MobileNet from a URL (the browser serves it from /models) and cut it. */
export async function loadExtractor(tf, modelUrl = PILL.MODEL_PATH) {
  return truncate(tf, await tf.loadLayersModel(modelUrl));
}

/** Image (H×W×3, values 0–255) → 512 numbers, unit length. Disposes `pixels`. */
export function embedPixels(tf, extractor, pixels) {
  const v = tf.tidy(() => {
    const x = tf.image.resizeBilinear(pixels.toFloat(), [PILL.INPUT_SIZE, PILL.INPUT_SIZE]).div(127.5).sub(1).expandDims(0);
    return extractor.predict(x).mean([1, 2]).dataSync();
  });
  pixels.dispose();
  return l2normalize(Array.from(v));
}
