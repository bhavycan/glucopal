// Pill recognition in the browser: a frozen MobileNet turns a photo into 512 numbers, and a small
// classifier trained on the user's own pill photos says which medicine it is. TensorFlow.js is
// loaded only when a camera screen needs it, so it stays out of the main bundle.
import { api } from '../api.js';
import { PILL, loadExtractor, embedPixels, trainPillHead, classifyEmbedding, holdoutAccuracy } from '@glucopal/ml/vision';

let enginePromise = null;

/** Tests swap in { tf, embed(source) } instead of downloading MobileNet. */
export function __setTestEngine(engine) {
  enginePromise = Promise.resolve(engine);
}

const sizeOf = (s) => ({ w: s.videoWidth || s.naturalWidth || s.width, h: s.videoHeight || s.naturalHeight || s.height });

/** Centre square of a video frame or image, drawn at `size`×`size`. */
export function squareCanvas(source, size) {
  const { w, h } = sizeOf(source);
  if (!w || !h) throw new Error('Camera is not ready yet');
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d').drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return canvas;
}

async function createEngine() {
  const tf = await import('@tensorflow/tfjs');
  try {
    await tf.setBackend('webgl');
  } catch {
    await tf.setBackend('cpu');
  }
  await tf.ready();
  const extractor = await loadExtractor(tf, PILL.MODEL_PATH);
  return {
    tf,
    embed: async (source) => embedPixels(tf, extractor, tf.browser.fromPixels(squareCanvas(source, PILL.INPUT_SIZE))),
  };
}

/** TensorFlow.js + MobileNet, loaded once. A failed load (e.g. assets missing) can be retried. */
export function getEngine() {
  if (!enginePromise) {
    enginePromise = createEngine().catch((err) => {
      enginePromise = null;
      throw new Error(`Couldn't load the pill model (${err.message}). Run npm run vision-assets and reload.`);
    });
  }
  return enginePromise;
}

/** Photo or video frame → 512 numbers, unit length. */
export async function embedSource(source) {
  return (await getEngine()).embed(source);
}

/** A 96×96 JPEG thumbnail of the centre of the photo, for showing what was taught. */
export function thumbOf(source) {
  return squareCanvas(source, 96).toDataURL('image/jpeg', 0.7);
}

/** A picked file (photo from the gallery or phone camera) as an image element. */
export function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name} is not an image GlucoPal can read`)); };
    img.src = url;
  });
}

/**
 * Fetch the user's taught pills and train the classifier on them.
 * Returns { medicines, classify(source), accuracy() }.
 */
export async function loadRecognizer() {
  const samples = await api('/api/pills/samples');
  const medicines = samples.map((s) => ({ medicineId: s.medicineId, name: s.name, strength: s.strength, photos: s.embeddings.length }));
  if (!samples.length) {
    return {
      medicines,
      classify: async () => classifyEmbedding(null, null, [], []),
      accuracy: async () => ({ accuracy: 0, n: 0 }),
    };
  }
  const { tf } = await getEngine();
  const head = await trainPillHead(tf, samples);
  return {
    medicines,
    classify: async (source) => classifyEmbedding(tf, head, samples, await embedSource(source)),
    accuracy: () => holdoutAccuracy(tf, samples),
  };
}
