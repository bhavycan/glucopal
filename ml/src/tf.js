let cached = null;
let backendName = 'unknown';

/** TensorFlow.js: the native Node backend when it installed, otherwise the pure-JS build. */
export async function getTf() {
  if (cached) return cached;
  try {
    if (process.env.GLUCOPAL_PURE_TF) throw new Error('forced pure tfjs');
    cached = await import('@tensorflow/tfjs-node');
    backendName = 'tfjs-node';
  } catch {
    cached = await import('@tensorflow/tfjs');
    await cached.setBackend('cpu');
    backendName = 'tfjs (pure JavaScript)';
  }
  cached = cached.default && cached.default.sequential ? cached.default : cached;
  return cached;
}

export function getTfBackendName() {
  return backendName;
}
