import { Link as RouterLink, useInRouterContext } from 'react-router-dom';

/** A router link inside the app, a plain link when rendered on its own (tests, print). */
function Link({ to, ...rest }) {
  return useInRouterContext() ? <RouterLink to={to} {...rest} /> : <a href={to} {...rest} />;
}
import Explainer from './Explainer.jsx';
import ConfusionMatrix from './ConfusionMatrix.jsx';
import CompareBars from './CompareBars.jsx';

const pct = (v) => `${Math.round(v * 100)}%`;
const SHORT = {
  log_glucose: 'Log', took_dose: 'Took', skip_dose: 'Skip', outlook: 'Outlook', explain: 'Why', adherence: 'Stats',
  next_dose: 'Next', what_if: 'What-if', report: 'Report', symptom: 'Sympt.', help: 'Help',
};

function Section({ title, explain, children }) {
  return (
    <section className="lab-section">
      <h2 className="section-title">{title}</h2>
      <Explainer>{explain}</Explainer>
      {children}
    </section>
  );
}

/** The map of every AI technique in the app, for presenting. */
export function AiMap() {
  const rows = [
    ['Logistic regression vs MLP', 'Will this dose be missed?', 'Supervised · binary classification'],
    ['Dense net vs LSTM', 'Glucose low / in range / high in 6 h', 'Deep learning · sequence model'],
    ['Transfer learning', 'Your own fine-tuned models after 14 days', 'Personalisation'],
    ['k-means clustering', 'Kinds of days that go with misses', 'Unsupervised'],
    ['Active learning', 'One quick question when the model is unsure', 'Human in the loop'],
    ['MobileNet + small head', 'Which of your pills is this?', 'Computer vision · transfer learning'],
    ['MobileNet ImageNet', 'What food is on the plate, how many carbs?', 'Computer vision'],
    ['Tesseract OCR', 'Read a prescription photo', 'Computer vision · OCR'],
    ['Naive Bayes + entities', 'Ask GlucoPal by voice or text', 'NLP · speech'],
    ['Occlusion attribution', '"Why?" behind every prediction', 'Explainable AI'],
    ['Physiology simulation + fit', 'Digital twin of your glucose', 'Hybrid AI · simulation'],
    ['Counterfactual search', 'Smallest change that helps', 'Explainable AI · planning'],
    ['Robust z-score (MAD)', 'Unusual readings in the doctor report', 'Anomaly detection'],
    ['Safety rules', 'Warnings that never depend on a model', 'Symbolic AI'],
  ];
  return (
    <Section title="Every AI technique in GlucoPal" explain="Fourteen techniques, each solving one real problem. Classic machine learning, deep learning, computer vision, NLP, explainable AI and simulation all work together.">
      <div className="card">
        <table className="metric-table small">
          <thead><tr><th>Technique</th><th>What it does</th><th>Type</th></tr></thead>
          <tbody>{rows.map(([a, b, c]) => <tr key={a}><th>{a}</th><td style={{ textAlign: 'left' }}>{b}</td><td style={{ textAlign: 'left' }} className="muted">{c}</td></tr>)}</tbody>
        </table>
      </div>
    </Section>
  );
}

export function NlpSection({ nlp }) {
  if (!nlp) return null;
  return (
    <Section
      title="Ask GlucoPal: language understanding"
      explain="Natural language processing. Your words are split into tokens (numbers become <num>), turned into word and word-pair counts, and a multinomial Naive Bayes classifier picks one of 11 intents. Entity extraction finds the numbers, food, time and medicine; a misspelt medicine is matched by edit distance (Levenshtein). The browser's speech recogniser turns voice into text, and replies can be read aloud."
    >
      <div className="card">
        <h3 className="lab-h3">Held-out test set ({nlp.testSize} sentences, trained on {nlp.trainSize}, vocabulary {nlp.vocabSize})</h3>
        <CompareBars items={[{ label: 'Accuracy', value: nlp.accuracy, highlight: true }, { label: 'Macro-F1', value: nlp.macroF1 }]} baseline={{ value: 1 / nlp.intents.length, label: 'random guessing' }} />
        <div className="small muted" style={{ marginTop: 8 }}>
          The training sentences are generated from templates with random slot values, filler words and typos (data augmentation). Real speech is messier, so a guess below 45% confidence falls back to "help" instead of acting.
        </div>
      </div>
      <div className="card" style={{ overflowX: 'auto' }}>
        <h3 className="lab-h3">Confusion matrix</h3>
        <ConfusionMatrix cm={nlp.cm} labels={nlp.intents.map((i) => SHORT[i] || i)} />
      </div>
    </Section>
  );
}

export function NewToolsSection() {
  return (
    <>
      <Section
        title="Explainable AI"
        explain="A prediction you can't question is hard to trust. On Today, tap “Why?” under the glucose outlook. For one input at a time, GlucoPal swaps your value for the training average and re-runs the network; the change in probability is that input's contribution (occlusion attribution, a model-agnostic cousin of SHAP)."
      >
        <div className="card row"><div className="grow small">See it on your own prediction.</div><Link className="btn small ghost" to="/today?why=1">Open “Why?”</Link></div>
      </Section>
      <Section
        title="Digital twin and AI coach"
        explain="Hybrid AI: a physiology simulation (meals raise glucose, medicine and exercise lower it) runs beside the neural network. It starts from your last reading, replays your real doses to estimate medicine cover, and is calibrated to your own readings by least squares. The coach searches small changes (counterfactuals: walk, swap the meal, take the dose) and ranks them by the time-in-range gain and the drop in the network's risk."
      >
        <div className="card row"><div className="grow small">Try “what if I eat pizza and skip my tablet?”.</div><Link className="btn small ghost" to="/twin">Open twin</Link></div>
      </Section>
      <Section
        title="Meal recognition"
        explain="MobileNet, a convolutional network trained on ImageNet, classifies a meal photo in the browser. Its ~40 food classes are mapped to typical carb servings, and the estimate goes straight into the digital twin."
      >
        <div className="card row"><div className="grow small">Point the camera at a plate.</div><Link className="btn small ghost" to="/meal">Snap a meal</Link></div>
      </Section>
      <Section
        title="Doctor report and anomaly detection"
        explain="The standard clinical metrics (time in range, GMI estimated HbA1c, CV), an ambulatory glucose profile (percentile bands per hour), and anomaly detection with a robust z-score: median and MAD, so the outliers can't drag the average towards themselves. The summary paragraph is written by template-based natural-language generation."
      >
        <div className="card row"><div className="grow small">Printable, ready for the clinic.</div><Link className="btn small ghost" to="/report">Open report</Link></div>
      </Section>
    </>
  );
}
