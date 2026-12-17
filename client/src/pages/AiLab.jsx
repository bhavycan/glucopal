import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { PERSONAL_MIN_DAYS } from '../format.js';
import Explainer from '../components/lab/Explainer.jsx';
import DatasetCards from '../components/lab/DatasetCards.jsx';
import TrainingCurve from '../components/lab/TrainingCurve.jsx';
import ConfusionMatrix from '../components/lab/ConfusionMatrix.jsx';
import MetricTable from '../components/lab/MetricTable.jsx';
import CompareBars from '../components/lab/CompareBars.jsx';
import ImportanceBars from '../components/lab/ImportanceBars.jsx';
import HabitSection from '../components/lab/HabitSection.jsx';
import { PillSection, OcrSection } from '../components/lab/PillSection.jsx';
import { AiMap, NlpSection, NewToolsSection } from '../components/lab/NewAiSections.jsx';

const pct = (v) => `${Math.round(v * 100)}%`;
const NAMES = { logistic: 'Logistic regression', mlp: 'Neural network (MLP)', dense: 'Dense network', lstm: 'LSTM (sequence)' };
const GLUCOSE_CLASSES = [{ key: 'low', label: 'Low' }, { key: 'normal', label: 'In range' }, { key: 'high', label: 'High' }];

function Section({ title, explain, children }) {
  return (
    <section className="lab-section">
      <h2 className="section-title">{title}</h2>
      <Explainer>{explain}</Explainer>
      {children}
    </section>
  );
}

function MissedSection({ missed }) {
  const best = missed.candidates[missed.chosen];
  return (
    <Section
      title="Missed-dose model"
      explain="This is binary classification: will this dose be missed, yes or no? We train a logistic regression and a small neural network (MLP) and keep the one with the higher AUC on data it never saw."
    >
      <div className="card">
        <h3 className="lab-h3">AUC on the test set (higher is better, 0.5 = guessing)</h3>
        <CompareBars
          items={Object.entries(missed.candidates).map(([k, m]) => ({ label: NAMES[k] || k, value: m.auc, highlight: k === missed.chosen }))}
          baseline={{ value: 0.5, label: 'random guessing' }}
        />
      </div>
      <div className="card">
        <h3 className="lab-h3">Training curve: {NAMES[missed.chosen]}</h3>
        <TrainingCurve history={best.history} />
        <div className="small muted">If validation loss rises while training loss keeps falling, the model is overfitting. Early stopping keeps the best epoch.</div>
      </div>
      <div className="card">
        <h3 className="lab-h3">Confusion matrix</h3>
        <ConfusionMatrix cm={best.cm} labels={['Taken', 'Missed']} />
      </div>
      {missed.importance?.length > 0 && (
        <div className="card">
          <h3 className="lab-h3">What matters most (permutation importance)</h3>
          <ImportanceBars items={missed.importance.map((i) => ({ label: i.feature, value: i.drop }))} />
          <div className="small muted">How much the AUC drops when we shuffle one input.</div>
        </div>
      )}
    </Section>
  );
}

function GlucoseSection({ glucose }) {
  const best = glucose.candidates[glucose.chosen];
  return (
    <Section
      title="Glucose model"
      explain="This is multi-class classification of where glucose will be in the next 6 hours: low, in range or high. We judge it by macro-F1, because always guessing 'in range' already gets high accuracy but never warns anyone."
    >
      <div className="card">
        <h3 className="lab-h3">Macro-F1 on the test set</h3>
        <CompareBars
          items={Object.entries(glucose.candidates).map(([k, m]) => ({ label: NAMES[k] || k, value: m.macroF1, highlight: k === glucose.chosen }))}
          baseline={glucose.majorityBaseline && { value: glucose.majorityBaseline.macroF1, label: 'always guess "in range"' }}
        />
      </div>
      <div className="card">
        <h3 className="lab-h3">Recall per class</h3>
        <MetricTable candidates={glucose.candidates} classes={GLUCOSE_CLASSES} chosen={glucose.chosen} important="low" />
        <div className="small muted">Recall = share of real lows (or highs) the model caught. A weak low-glucose recall is marked in red: lows are rare, so they are the hardest to learn and the most important to catch.</div>
      </div>
      <div className="card">
        <h3 className="lab-h3">Confusion matrix: {NAMES[glucose.chosen]}</h3>
        <ConfusionMatrix cm={best.cm} labels={GLUCOSE_CLASSES.map((c) => c.label)} />
      </div>
    </Section>
  );
}

function PersonalSection({ lab }) {
  const p = lab.personal;
  const rows = [];
  if (p?.missed?.metrics?.general) rows.push(['Missed-dose AUC', p.missed.metrics.general.auc, p.missed.metrics.personal?.auc, p.missed.chosen, p.missed.reason]);
  if (p?.glucose?.metrics?.general) rows.push(['Glucose macro-F1', p.glucose.metrics.general.macroF1, p.glucose.metrics.personal?.macroF1, p.glucose.chosen, p.glucose.reason]);
  return (
    <Section
      title="Personalisation"
      explain={`This is transfer learning: after ${PERSONAL_MIN_DAYS} days of your answers, GlucoPal fine-tunes the general model on your own history. It only keeps your personal model if it predicts your data better than the general one.`}
    >
      {lab.coldStart && (
        <div className="notice small">Learning your routine (day {Math.min(lab.daysOfData, PERSONAL_MIN_DAYS)} of {PERSONAL_MIN_DAYS}). Until then you get the general model.</div>
      )}
      {rows.map(([name, general, personal, chosen, reason]) => (
        <div key={name} className="card">
          <h3 className="lab-h3">{name} on your data · using the {chosen} model</h3>
          <CompareBars items={[
            { label: 'General', value: general, highlight: chosen === 'general' },
            { label: 'Personal', value: personal, highlight: chosen === 'personal' },
          ]} />
          {reason && <div className="small muted">Kept the general model: {reason}.</div>}
        </div>
      ))}
      {p?.feedback?.rated > 0 && (
        <div className="card small">
          You rated <strong>{p.feedback.rated}</strong> warnings: <strong>{p.feedback.correct}</strong> came true ({pct(p.feedback.correct / p.feedback.rated)}).
        </div>
      )}
      {!lab.coldStart && !rows.length && <div className="card small muted">No personal training yet. Tap Retrain now, or wait for the nightly retrain at 3 AM.</div>}
    </Section>
  );
}

function PimaSection({ pima }) {
  return (
    <Section
      title="Warm-up: Pima logistic regression"
      explain={`Our first model: a logistic regression on ${pima.rows} real patients that predicts a diabetes diagnosis (AUC ${pima.auc.toFixed(2)}, accuracy ${pct(pima.accuracy)}). Each bar is a learned weight, so you can see which measurements push the prediction up or down.`}
    >
      <div className="card">
        <ImportanceBars signed items={pima.weights.map((w) => ({ label: w.feature, value: w.weight }))} format={(v) => v.toFixed(2)} />
      </div>
    </Section>
  );
}

function Retrain({ onDone }) {
  const [state, setState] = useState({ busy: false, msg: null });
  async function go() {
    setState({ busy: true, msg: 'Training on your data…' });
    try {
      const r = await api('/api/ai/retrain', { method: 'POST' });
      setState({ busy: false, msg: r.coldStart ? `Not enough data yet (day ${r.daysOfData} of ${PERSONAL_MIN_DAYS}).` : `Done. Missed-dose: ${r.chosen.missed} model, glucose: ${r.chosen.glucose} model.` });
      onDone();
    } catch (e) {
      setState({ busy: false, msg: e.message });
    }
  }
  return (
    <div className="card row">
      <div className="grow small">{state.msg || 'Fine-tune the models on your latest answers.'}</div>
      <button className="btn small" disabled={state.busy} onClick={go}>Retrain now</button>
    </div>
  );
}

export default function AiLab() {
  const [lab, setLab] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => { api('/api/ai/lab').then(setLab).catch(setError); }, []);
  useEffect(load, [load]);

  const g = lab?.general;
  return (
    <main className="page">
      <h1 className="page-title">AI Lab</h1>
      <p className="page-sub">How GlucoPal's models were trained, how well they do, and how they adapt to you.{lab && <> Running on {lab.backend}.</>}</p>
      {error && <div className="alert" role="alert">{error.message}</div>}
      {!lab && !error && <div className="card empty">Loading…</div>}
      {lab && <AiMap />}
      {lab && !g && (
        <div className="card empty">No models trained yet. Run <code>npm run pretrain</code> to train the models, then reload this page.</div>
      )}
      {g && (
        <>
          <Section
            title="Data"
            explain="Models learn from labelled examples. GlucoPal combines public medical datasets with simulated patients whose habits and glucose follow realistic rules, so the models work before you have logged anything."
          >
            <DatasetCards datasets={g.datasets} />
          </Section>
          {g.missed && <MissedSection missed={g.missed} />}
          {g.glucose && <GlucoseSection glucose={g.glucose} />}
          <PersonalSection lab={lab} />
          {g.pima?.weights && <PimaSection pima={g.pima} />}
        </>
      )}
      {lab && (
        <>
          <HabitSection habits={lab.habits} />
          <PillSection pillCheck={lab.pillCheck} />
          <OcrSection />
          <NlpSection nlp={lab.nlp} />
          <NewToolsSection />
        </>
      )}
      {g && <Retrain onDone={load} />}
    </main>
  );
}
