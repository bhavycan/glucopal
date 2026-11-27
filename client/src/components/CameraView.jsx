import { useEffect, useRef } from 'react';
import { cameraSupported, open } from '../device/camera.js';

export const NO_CAMERA = 'Camera not available.';
export const BLOCKED_CAMERA = 'Camera access is blocked.';

/** Live camera preview. Calls onReady(videoEl) once streaming, or onError(message) if there is no camera. */
export default function CameraView({ onReady, onError, children }) {
  const videoRef = useRef(null);
  useEffect(() => {
    let stop = null;
    let cancelled = false;
    if (!cameraSupported()) {
      onError(NO_CAMERA);
      return undefined;
    }
    open(videoRef.current, { facingMode: 'environment' })
      .then((s) => {
        if (cancelled) { s(); return; }
        stop = s;
        onReady(videoRef.current);
      })
      .catch((err) => !cancelled && onError(err?.name === 'NotAllowedError' ? BLOCKED_CAMERA : NO_CAMERA));
    return () => { cancelled = true; stop?.(); };
    // Start the camera once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="camera-box">
      <video ref={videoRef} playsInline muted aria-label="Camera preview" />
      <div className="camera-guide" aria-hidden="true" />
      {children}
    </div>
  );
}
