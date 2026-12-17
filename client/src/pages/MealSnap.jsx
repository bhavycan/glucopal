import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { recognizeMeal } from '../vision/food.js';
import { readImageFile } from '../vision/pills.js';
import CameraView from '../components/CameraView.jsx';
import Explainer from '../components/lab/Explainer.jsx';

const pct = (p) => `${Math.round(p * 100)}%`;
const LOAD = { low: 'Low carb', medium: 'Medium carb', high: 'High carb' };

/** Snap a meal: MobileNet guesses the food, GlucoPal estimates carbs and sends them to the twin. */
export default function MealSnap() {
  const navigate = useNavigate();
  const [video, setVideo] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [result, setResult] = useState(null);
  const [carbs, setCarbs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function run(source, preview) {
    setBusy(true);
    setError(null);
    try {
      const r = await recognizeMeal(source);
      setResult(r);
      setCarbs(r.carbs ?? 45);
      setPhoto(preview);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function snap() {
    if (!video) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    await run(video, c.toDataURL('image/jpeg', 0.8));
  }

  async function choose(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const img = await readImageFile(file);
      const c = document.createElement('canvas');
      const scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      await run(img, c.toDataURL('image/jpeg', 0.85));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <main className="page">
      <Link to="/twin" className="link-btn">← Digital twin</Link>
      <h1 className="page-title">Snap your meal</h1>
      <p className="page-sub">Point the camera at your plate. GlucoPal guesses the food and its carbs, then shows what it will do to your glucose.</p>
      {error && <div className="alert" role="alert">{error.message}</div>}

      {!result && (
        <>
          {!cameraError && <CameraView onReady={setVideo} onError={setCameraError} />}
          {cameraError && <div className="notice small">{cameraError} Choose a photo instead.</div>}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            {!cameraError && <button className="btn grow" onClick={snap} disabled={!video || busy}>{busy ? 'Looking…' : '📸 Snap'}</button>}
            <label className={`btn ${cameraError ? 'grow' : ''} light file-btn`}>
              🖼️ Choose photo
              <input type="file" accept="image/*" capture="environment" onChange={choose} disabled={busy} aria-label="Choose a meal photo" />
            </label>
          </div>
        </>
      )}

      {result && (
        <div className="card">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            {photo && <img className="meal-photo" src={photo} alt="Your meal" />}
            <div className="grow">
              {result.foods.length ? (
                <>
                  <div className="small muted">Looks like</div>
                  <strong style={{ fontSize: '1.2rem' }}>{result.foods[0].name}</strong>
                  <div><span className={`chip load-${result.foods[0].load}`}>{LOAD[result.foods[0].load]}</span></div>
                </>
              ) : (
                <div className="small">I couldn't recognise a food I know. Set the carbs yourself below.</div>
              )}
            </div>
          </div>
          {result.foods.length > 0 && (
            <div className="rank-bars" aria-label="What the model sees">
              {result.foods.map((f) => (
                <div className="rank-bar" key={f.classIndex}>
                  <span>{f.name}</span>
                  <span className="track"><span className="fill" style={{ width: pct(f.prob), display: 'block' }} /></span>
                  <span className="muted">{pct(f.prob)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="field" style={{ marginTop: 14 }}>
            <span>Estimated carbs: {carbs} g (adjust if your portion is different)</span>
            <input className="slider" type="range" min="0" max="150" step="5" value={carbs} aria-label="Carbs in grams" onChange={(e) => setCarbs(Number(e.target.value))} />
          </div>
          <button className="btn block" onClick={() => navigate(`/twin?carbs=${carbs}`)}>Simulate on my digital twin →</button>
          <button className="link-btn" onClick={() => { setResult(null); setPhoto(null); }}>Take another photo</button>
        </div>
      )}

      <Explainer>
        This is <strong>image classification</strong> with MobileNet, a convolutional neural network trained on 1.2 million
        ImageNet photos. It runs inside your phone's browser (no photo leaves the device). Of its 1,000 classes, about 40 are foods.
        GlucoPal maps those to typical carbohydrate servings, and the estimate goes into the digital twin.
      </Explainer>
    </main>
  );
}
