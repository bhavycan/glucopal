/*
 * "Ask GlucoPal": understanding what the user typed or said.
 *
 * 1. Tokenise: lower-case words; numbers become <num> so "sugar is 145" and "sugar is 92" look alike.
 * 2. Features: unigrams + bigrams (bag of n-grams).
 * 3. Classifier: multinomial Naive Bayes with Laplace smoothing, trained on a corpus generated from
 *    templates × slot values (data augmentation). Runs in a few milliseconds in the browser or on Node.
 * 4. Entities: glucose number, reading context, medicine (fuzzy match with edit distance), food and
 *    carbs, exercise minutes, symptom.
 * Low-confidence predictions fall back to "help" instead of guessing.
 */
import { mulberry32 } from '../sim/random.js';

export const INTENTS = [
  'log_glucose', 'took_dose', 'skip_dose', 'outlook', 'explain', 'adherence', 'next_dose', 'what_if', 'report', 'symptom', 'help',
];

export const INTENT_LABELS = {
  log_glucose: 'Log a glucose reading',
  took_dose: 'Mark a dose as taken',
  skip_dose: 'Mark a dose as skipped',
  outlook: 'Glucose outlook',
  explain: 'Explain a prediction',
  adherence: 'How am I doing',
  next_dose: 'Next dose',
  what_if: 'What-if (digital twin)',
  report: 'Doctor report',
  symptom: 'Report a symptom',
  help: 'Help / small talk',
};

const SLOTS = {
  sugar: ['sugar', 'glucose', 'blood sugar', 'bg', 'sugar level', 'glucose level', 'reading', 'blood glucose'],
  num: ['145', '92', '210', '180', '65', '120', '300', '7.8', '110', '88'],
  ctx: ['', 'fasting', 'after lunch', 'before dinner', 'after breakfast', 'at bedtime', 'before breakfast', 'after eating', 'this morning'],
  med: ['metformin', 'my tablet', 'my pill', 'my insulin', 'glimepiride', 'my medicine', 'my meds', 'the evening dose', 'my morning dose', 'insulin', 'my dose', 'lantus', 'aspart'],
  food: ['pizza', 'rice', 'a burger', 'ice cream', 'a banana', 'pasta', 'cake', 'two rotis', 'biryani', 'a sandwich', 'dessert', 'noodles'],
  activity: ['walk', 'go for a run', 'exercise', 'do yoga', 'cycle', 'go to the gym', 'walk for 30 minutes'],
  symptom: ['shaky', 'dizzy', 'thirsty', 'sweaty', 'tired', 'weak', 'confused', 'light headed', 'very thirsty', 'blurry vision'],
};

const TEMPLATES = {
  log_glucose: [
    'my {sugar} is {num} {ctx}', '{sugar} {num} {ctx}', 'log {num} {ctx}', 'log my {sugar} {num}', 'record {sugar} {num}',
    'i just checked my {sugar} it was {num}', '{num} {ctx}', 'add a reading of {num}', 'note {sugar} {num} {ctx}',
    'my {sugar} reading is {num}', 'checked {sugar} {num}', 'save {num} as my {sugar}', 'i got {num} on my meter',
    'meter says {num}', 'it is {num} {ctx}', 'enter {sugar} {num}', 'my reading {ctx} was {num}',
  ],
  took_dose: [
    'i took {med}', 'took {med}', 'i have taken {med}', 'done with {med}', 'had {med}', 'i just had {med}',
    'mark {med} as taken', '{med} taken', 'i injected {med}', 'finished {med}', 'yes i took it', 'already took {med}',
    'just took {med} now', 'i swallowed {med}', 'took my dose', 'i took the tablet', 'dose done',
  ],
  skip_dose: [
    'i skipped {med}', 'skip {med}', 'i missed {med}', 'i forgot {med}', 'i will not take {med} today', 'not taking {med}',
    'mark {med} as skipped', 'i did not take {med}', 'missed my dose', 'i forgot to take {med}', 'skipping {med} tonight',
    'i ran out of {med}', 'no {med} today', 'cancel {med}', 'i didnt take {med}',
  ],
  outlook: [
    'how will my {sugar} be', 'will i go low', 'will i go high', 'am i going to have a low', 'predict my {sugar}',
    'what is my forecast', 'forecast for the next hours', 'what will my {sugar} be later', 'is my {sugar} going up',
    'risk of a hypo', 'any risk today', 'how does my {sugar} look', 'what is my outlook', 'will my {sugar} drop',
    'am i at risk', 'what does the ai predict', 'next 6 hours',
  ],
  explain: [
    'why', 'why is my risk high', 'explain the prediction', 'why did you say that', 'why will i go high', 'why low',
    'explain why', 'what is causing this', 'what made the ai think that', 'reason for the warning', 'why am i at risk',
    'explain my outlook', 'which factors matter', 'tell me why', 'why the warning',
  ],
  adherence: [
    'how am i doing', 'what is my streak', 'how many doses did i miss', 'show my progress', 'adherence this week',
    'how good have i been', 'did i miss any doses', 'my stats', 'how consistent am i', 'how many did i take this week',
    'am i on track', 'give me a summary', 'my score', 'weekly summary',
  ],
  next_dose: [
    'when is my next dose', 'what do i take next', 'next medicine', 'when should i take {med}', 'what is due',
    'anything due now', 'what is next', 'next pill', 'when is {med} due', 'do i have a dose now', 'upcoming doses',
    'what medicine now', 'remaining doses today',
  ],
  what_if: [
    'what if i eat {food}', 'what happens if i eat {food}', 'can i have {food}', 'what if i {activity}',
    'if i {activity} what happens', 'should i eat {food}', 'what if i skip lunch', 'what if i skip {med}',
    'simulate eating {food}', 'what will {food} do to my {sugar}', 'is {food} ok', 'what if i have {food} for dinner',
    'open the digital twin', 'simulate my day', 'what if i {activity} after {food}',
  ],
  report: [
    'make a report for my doctor', 'doctor report', 'show my report', 'export my data', 'create a pdf for my doctor',
    'monthly report', 'summary for my doctor', 'print my report', 'share with my doctor', 'clinic report',
    'my a1c estimate', 'time in range', 'show my agp',
  ],
  symptom: [
    'i feel {symptom}', 'i am {symptom}', 'feeling {symptom}', 'i feel very {symptom}', 'im {symptom}',
    'i am feeling {symptom} and {symptom}', 'suddenly {symptom}', 'i got {symptom}', 'feeling a bit {symptom}',
    'i feel {symptom} after {activity}',
  ],
  help: [
    'hi', 'hello', 'hey', 'what can you do', 'help', 'thanks', 'thank you', 'who are you', 'good morning',
    'how does this work', 'what can i ask', 'ok', 'cool', 'nice', 'hello glucopal',
  ],
};

export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)/g, ' $1 ')
    .replace(/[^a-z0-9.' ]+/g, ' ')
    .replace(/'/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (/^\d+(\.\d+)?$/.test(t) ? '<num>' : t.replace(/\.+$/, '')))
    .filter(Boolean);
}

export function ngrams(tokens) {
  const out = tokens.slice();
  for (let i = 0; i + 1 < tokens.length; i++) out.push(`${tokens[i]}_${tokens[i + 1]}`);
  return out;
}

const PRE = ['', '', '', 'hey ', 'glucopal ', 'please ', 'ok ', 'um ', 'can you tell me ', 'quick question '];
const POST = ['', '', '', ' please', ' now', ' thanks', ' glucopal', '?'];
const pickOf = (arr, rng) => arr[Math.floor(rng() * arr.length)];

/** One random typo (a dropped or doubled letter) in a longer word, like real typing. */
function typo(text, rng) {
  const words = text.split(' ');
  const long = words.map((w, i) => [w, i]).filter(([w]) => w.length > 4 && !w.includes('{'));
  if (!long.length) return text;
  const [w, i] = pickOf(long, rng);
  const at = 1 + Math.floor(rng() * (w.length - 2));
  words[i] = rng() < 0.5 ? w.slice(0, at) + w.slice(at + 1) : w.slice(0, at) + w[at] + w.slice(at);
  return words.join(' ');
}

/** Fill the slots, then augment: filler words before/after and, sometimes, a typo. */
function fill(template, rng, augment = true) {
  let t = template.replace(/\{(\w+)\}/g, (_, k) => pickOf(SLOTS[k], rng));
  if (augment) {
    t = pickOf(PRE, rng) + t + pickOf(POST, rng);
    if (rng() < 0.25) t = typo(t, rng);
  }
  return t.replace(/\s+/g, ' ').trim();
}

/** Templates × random slot values → labelled sentences. */
export function intentCorpus({ perTemplate = 12, seed = 7 } = {}) {
  const rng = mulberry32(seed);
  const rows = [];
  for (const intent of INTENTS) {
    for (const tpl of TEMPLATES[intent]) {
      const n = tpl.includes('{') ? perTemplate : Math.ceil(perTemplate / 2);
      const seen = new Set();
      for (let i = 0; i < n; i++) {
        const text = fill(tpl, rng, i > 0);
        if (seen.has(text)) continue;
        seen.add(text);
        rows.push({ text, intent });
      }
    }
  }
  return rows;
}

/** Multinomial Naive Bayes with Laplace smoothing. */
export function trainIntentModel(rows, { alpha = 0.5 } = {}) {
  const counts = {};
  const totals = {};
  const docs = {};
  const vocab = new Set();
  for (const c of INTENTS) { counts[c] = {}; totals[c] = 0; docs[c] = 0; }
  for (const { text, intent } of rows) {
    docs[intent] += 1;
    for (const g of ngrams(tokenize(text))) {
      vocab.add(g);
      counts[intent][g] = (counts[intent][g] || 0) + 1;
      totals[intent] += 1;
    }
  }
  const n = rows.length;
  return {
    alpha,
    vocabSize: vocab.size,
    priors: Object.fromEntries(INTENTS.map((c) => [c, Math.log((docs[c] + 1) / (n + INTENTS.length))])),
    counts,
    totals,
  };
}

/** Probabilities for every intent (softmax of the log-likelihoods). */
export function predictIntent(model, text) {
  const grams = ngrams(tokenize(text)).filter((g) => INTENTS.some((c) => model.counts[c][g]));
  const logp = INTENTS.map((c) => {
    let s = model.priors[c];
    const denom = model.totals[c] + model.alpha * model.vocabSize;
    for (const g of grams) s += Math.log(((model.counts[c][g] || 0) + model.alpha) / denom);
    return s;
  });
  const max = Math.max(...logp);
  const exp = logp.map((v) => Math.exp(v - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  const probs = Object.fromEntries(INTENTS.map((c, i) => [c, exp[i] / sum]));
  const intent = INTENTS.reduce((a, c) => (probs[c] > probs[a] ? c : a), INTENTS[0]);
  return { intent, confidence: probs[intent], probs, known: grams.length };
}

/** Stratified-ish split by shuffling with a fixed seed; returns accuracy, macro-F1 and confusion. */
export function evaluateIntentModel({ seed = 11, testShare = 0.25 } = {}) {
  const rows = intentCorpus();
  const rng = mulberry32(seed);
  const shuffled = rows.map((r) => [rng(), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  const cut = Math.round(shuffled.length * (1 - testShare));
  const train = shuffled.slice(0, cut);
  const test = shuffled.slice(cut);
  const model = trainIntentModel(train);
  const k = INTENTS.length;
  const cm = Array.from({ length: k }, () => Array(k).fill(0));
  for (const r of test) cm[INTENTS.indexOf(r.intent)][INTENTS.indexOf(predictIntent(model, r.text).intent)] += 1;
  const correct = cm.reduce((s, row, i) => s + row[i], 0);
  const f1s = INTENTS.map((_, i) => {
    const tp = cm[i][i];
    const fp = cm.reduce((s, row, j) => s + (j === i ? 0 : row[i]), 0);
    const fn = cm[i].reduce((s, v, j) => s + (j === i ? 0 : v), 0);
    return tp === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn);
  });
  return {
    intents: INTENTS,
    labels: INTENTS.map((c) => INTENT_LABELS[c]),
    trainSize: train.length,
    testSize: test.length,
    vocabSize: model.vocabSize,
    accuracy: correct / test.length,
    macroF1: f1s.reduce((a, b) => a + b, 0) / k,
    perClassF1: Object.fromEntries(INTENTS.map((c, i) => [c, f1s[i]])),
    cm,
  };
}

let cachedModel = null;
/** The model trained on the full corpus, built once. */
export function intentModel() {
  if (!cachedModel) cachedModel = trainIntentModel(intentCorpus());
  return cachedModel;
}

// ---------- Entities ----------

export function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** Carbohydrate estimates (grams per typical serving) for foods people mention or photograph. */
export const FOOD_CARBS = {
  pizza: 70, burger: 45, cheeseburger: 45, 'hot dog': 30, hotdog: 30, rice: 55, biryani: 70, pasta: 60, spaghetti: 60,
  noodles: 55, bread: 30, roti: 18, rotis: 36, chapati: 18, sandwich: 35, cake: 45, dessert: 45, 'ice cream': 30,
  banana: 27, apple: 25, orange: 15, mango: 35, fries: 45, potato: 35, dosa: 40, idli: 25, burrito: 60, bagel: 50,
  pretzel: 45, salad: 10, eggs: 2, egg: 1, chicken: 0, paneer: 5, dal: 25, juice: 30, soda: 39, coke: 39, sweets: 40,
  ladoo: 30, jalebi: 45, oats: 30, cereal: 40, cookie: 20, cookies: 40, chocolate: 25, donut: 30, pancake: 30,
};

const CONTEXT_WORDS = [
  [/fasting|empty stomach|woke up|this morning before/, 'fasting'],
  [/before (breakfast|lunch|dinner|meal|eating)/, 'before_meal'],
  [/after (breakfast|lunch|dinner|meal|eating|food)|post ?meal/, 'after_meal'],
  [/bed ?time|before (bed|sleep)|night/, 'bedtime'],
];

const SYMPTOMS = ['shaky', 'dizzy', 'thirsty', 'sweaty', 'tired', 'weak', 'confused', 'light headed', 'lightheaded', 'blurry', 'hungry', 'headache', 'nauseous'];

export function extractEntities(text, { medicines = [] } = {}) {
  const lower = String(text).toLowerCase();
  const out = {};
  const nums = [...lower.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  const mmol = /mmol/.test(lower);
  const glucoseNum = nums.find((n) => (mmol || n < 35 ? n >= 1.5 && n <= 33 : n >= 20 && n <= 600));
  if (glucoseNum != null) {
    const isMmol = mmol || (glucoseNum < 35 && !Number.isInteger(glucoseNum));
    out.glucose = { value: glucoseNum, unit: isMmol ? 'mmol/L' : 'mg/dL', mgDl: Math.round(isMmol ? glucoseNum * 18 : glucoseNum) };
  }
  for (const [re, ctx] of CONTEXT_WORDS) if (re.test(lower)) { out.context = ctx; break; }

  const words = tokenize(lower);
  let bestMed = null;
  for (const m of medicines) {
    const name = m.name.toLowerCase();
    const parts = name.split(/\s+/);
    for (const w of words) {
      for (const p of parts) {
        if (p.length < 4) continue;
        const d = levenshtein(w, p);
        const score = 1 - d / Math.max(w.length, p.length);
        if (score >= 0.7 && (!bestMed || score > bestMed.score)) bestMed = { id: m.id, name: m.name, score };
      }
    }
  }
  if (!bestMed && /insulin/.test(lower)) {
    const ins = medicines.filter((m) => m.form === 'insulin');
    if (ins.length === 1) bestMed = { id: ins[0].id, name: ins[0].name, score: 0.6 };
  }
  if (bestMed) out.medicine = bestMed;
  if (/\b(tonight|evening|night)\b/.test(lower)) out.slot = 'evening';
  else if (/\b(morning|breakfast)\b/.test(lower)) out.slot = 'morning';

  const foods = Object.keys(FOOD_CARBS).filter((f) => new RegExp(`\\b${f}\\b`).test(lower));
  if (foods.length) {
    const qty = /\btwo\b|\b2\b/.test(lower) && !foods.some((f) => f.endsWith('s')) ? 2 : 1;
    out.food = { items: foods, carbs: foods.reduce((s, f) => s + FOOD_CARBS[f], 0) * qty };
  }
  if (/skip (lunch|dinner|breakfast|a meal|meal)/.test(lower)) out.food = { items: ['skipped meal'], carbs: 0 };
  const minutes = lower.match(/(\d+)\s*(min|minute)/);
  if (/walk|run|exercise|gym|yoga|cycle|cycling|jog|swim/.test(lower)) out.exercise = { minutes: minutes ? Number(minutes[1]) : 30 };
  const symptom = SYMPTOMS.find((s) => lower.includes(s));
  if (symptom) out.symptom = symptom.replace('lightheaded', 'light headed');
  return out;
}

/** Intent + confidence + entities, with a rule override for messages that are obviously a reading. */
export function understand(text, { medicines = [], minConfidence = 0.45 } = {}) {
  const pred = predictIntent(intentModel(), text);
  const entities = extractEntities(text, { medicines });
  let { intent } = pred;
  let { confidence } = pred;
  const bareNumber = /^\s*\d+(\.\d+)?\s*(mg\/?dl|mmol\/?l)?\s*$/i.test(text);
  if (bareNumber && entities.glucose) { intent = 'log_glucose'; confidence = Math.max(confidence, 0.9); }
  if (pred.known === 0 && !bareNumber) { intent = 'help'; confidence = 0; }
  else if (confidence < minConfidence && !bareNumber) intent = 'help';
  return { intent, confidence, probs: pred.probs, entities };
}
