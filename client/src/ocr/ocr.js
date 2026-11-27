// Optical character recognition with Tesseract.js, fully on this device: the worker, the WebAssembly
// engine and the English language data are served by GlucoPal itself (npm run vision-assets).

export const BROWSER_PATHS = { workerPath: '/tesseract/worker.min.js', corePath: '/tesseract/core', langPath: '/tesseract/lang' };

/**
 * Read the text in a prescription photo.
 * image: File, Blob, image element or (in Node) a Buffer. Returns { text, confidence 0–1 }.
 */
export async function readPrescription(image, { onProgress, paths = BROWSER_PATHS } = {}) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    ...paths,
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  });
  try {
    const { data } = await worker.recognize(image);
    onProgress?.(1);
    return { text: data.text, confidence: (data.confidence || 0) / 100 };
  } finally {
    await worker.terminate();
  }
}
