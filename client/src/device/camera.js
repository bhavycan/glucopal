// Camera access wrapper (used by pill scanning in Plan 3; swappable for Capacitor).
export function cameraSupported() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** Stream the camera into a <video>. Returns stop(). */
export async function open(videoEl, { facingMode = 'environment' } = {}) {
  if (!cameraSupported()) throw new Error('Camera is not available on this device');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode, width: { ideal: 640 } }, audio: false });
  videoEl.srcObject = stream;
  await videoEl.play().catch(() => {});
  return () => stream.getTracks().forEach((t) => t.stop());
}
