import { useState } from 'react';
import { PILL } from '@glucopal/ml/vision';
import { api } from '../api.js';
import { embedSource, thumbOf, readImageFile } from '../vision/pills.js';
import CameraView from './CameraView.jsx';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Teach GlucoPal what one of your pills looks like: about 15 photos from the camera or the gallery. */
export default function PillTeacher({ medicine, onClose, onSaved, captureDelay = 250 }) {
  const [video, setVideo] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function add(sources) {
    setBusy(true);
    setError(null);
    try {
      for (const source of sources) {
        const photo = { embedding: await embedSource(source), thumb: thumbOf(source) };
        setPhotos((p) => (p.length >= PILL.MAX_SAMPLES ? p : [...p, photo]));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function burst() {
    for (let i = 0; i < PILL.CAPTURE_DEFAULT; i++) {
      if (i) await sleep(captureDelay);
      await add([video]);
    }
  }

  async function choose(e) {
    const list = [...(e.target.files || [])];
    e.target.value = '';
    try {
      await add(await Promise.all(list.map(readImageFile)));
    } catch (err) {
      setError(err.message);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/medicines/${medicine.id}/pill-samples`, {
        method: 'PUT',
        body: { embeddings: photos.map((p) => p.embedding), thumbs: photos.map((p) => p.thumb) },
      });
      onSaved(photos.length);
    } catch (e) {
      setError(e.fields?.embeddings || e.message);
      setBusy(false);
    }
  }

  const enough = photos.length >= PILL.MIN_SAMPLES;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="teach-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="teach-title">Teach GlucoPal your {medicine.name}</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Hold one pill in front of the camera on a plain background. Move it a little between photos.
        </p>
        {!cameraError && <CameraView onReady={setVideo} onError={setCameraError} />}
        {cameraError && <div className="notice small">{cameraError} Choose photos instead.</div>}
        {error && <div className="alert" role="alert">{error}</div>}
        <div className="stack" style={{ marginTop: 10 }}>
          {video && !cameraError && (
            <button className="btn block" disabled={busy || photos.length >= PILL.MAX_SAMPLES} onClick={burst}>
              {busy ? 'Taking photos…' : `Take ${PILL.CAPTURE_DEFAULT} photos`}
            </button>
          )}
          <label className="btn block light file-btn">
            Choose photos
            <input type="file" accept="image/*" multiple onChange={choose} disabled={busy} aria-label="Choose photos" />
          </label>
        </div>
        <div className="row small" style={{ marginTop: 10 }}>
          <strong className="grow">{photos.length} photos</strong>
          {photos.length > 0 && <button className="link-btn small" onClick={() => setPhotos([])} disabled={busy}>Start over</button>}
        </div>
        {photos.length > 0 && (
          <div className="thumb-grid">{photos.map((p, i) => <img key={i} src={p.thumb} alt="" />)}</div>
        )}
        {!enough && <p className="small muted">Take at least {PILL.MIN_SAMPLES} photos</p>}
        <button className="btn block" style={{ marginTop: 10 }} disabled={busy || !enough} onClick={save}>Save photos</button>
        <button className="link-btn" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
