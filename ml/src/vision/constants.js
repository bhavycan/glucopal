/** Pill recognition settings shared by the browser, the server and the tests. */
export const PILL = Object.freeze({
  EMBED_DIM: 512, // MobileNet v1 0.50: conv_pw_13_relu has 512 channels; averaged over the 7×7 grid
  MIN_SAMPLES: 10, // photos needed to teach one medicine
  MAX_SAMPLES: 40,
  CAPTURE_DEFAULT: 15,
  SIMILARITY_MIN: 0.8, // below this cosine similarity to every taught photo → "not one of your medicines"
  CONFIDENCE_MIN: 0.7, // below this classifier probability → "not sure, try better light"
  INPUT_SIZE: 224,
  CUT_LAYER: 'conv_pw_13_relu',
  MODEL_PATH: '/models/mobilenet_v1_0.50_224/model.json',
});
