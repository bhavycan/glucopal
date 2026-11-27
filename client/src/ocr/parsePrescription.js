// Turns the text Tesseract read from a prescription photo into the prescription form's fields.
// Rules only (no AI here): a dictionary of common diabetes medicines plus the way doctors write
// timings ("1-0-1", "BD", "at bedtime"). The user always checks the result before saving.

const TABLETS = [
  ['metformin', 'Metformin'], ['glycomet', 'Metformin'], ['glimepiride', 'Glimepiride'], ['amaryl', 'Glimepiride'],
  ['gliclazide', 'Gliclazide'], ['glipizide', 'Glipizide'], ['glibenclamide', 'Glibenclamide'],
  ['sitagliptin', 'Sitagliptin'], ['januvia', 'Sitagliptin'], ['vildagliptin', 'Vildagliptin'], ['galvus', 'Vildagliptin'],
  ['linagliptin', 'Linagliptin'], ['trajenta', 'Linagliptin'], ['teneligliptin', 'Teneligliptin'],
  ['dapagliflozin', 'Dapagliflozin'], ['forxiga', 'Dapagliflozin'], ['empagliflozin', 'Empagliflozin'], ['jardiance', 'Empagliflozin'],
  ['canagliflozin', 'Canagliflozin'], ['pioglitazone', 'Pioglitazone'], ['acarbose', 'Acarbose'], ['voglibose', 'Voglibose'],
];
const INSULINS = [
  ['glargine', 'Insulin glargine', 'long'], ['lantus', 'Insulin glargine', 'long'], ['detemir', 'Insulin detemir', 'long'],
  ['levemir', 'Insulin detemir', 'long'], ['degludec', 'Insulin degludec', 'long'], ['tresiba', 'Insulin degludec', 'long'],
  ['nph', 'Insulin NPH', 'long'], ['aspart', 'Insulin aspart', 'rapid'], ['novorapid', 'Insulin aspart', 'rapid'],
  ['lispro', 'Insulin lispro', 'rapid'], ['humalog', 'Insulin lispro', 'rapid'], ['glulisine', 'Insulin glulisine', 'rapid'],
  ['regular insulin', 'Insulin regular', 'rapid'], ['insulin regular', 'Insulin regular', 'rapid'], ['actrapid', 'Insulin regular', 'rapid'],
];
const PREFIX = /^(?:\d+[.)]\s*)?(tab(?:let)?s?|cap(?:sule)?s?|inj(?:ection)?)\.?\s+/i;
const STOP_WORDS = new Set(['od', 'bd', 'bid', 'tds', 'tid', 'hs', 'qid', 'once', 'twice', 'daily', 'at', 'before', 'after', 'for', 'x']);

// OCR often reads o as 0 and l as 1 or |; used only to match names, never for numbers.
const fuzzy = (s) => s.toLowerCase().replace(/0/g, 'o').replace(/[|!]/g, 'l');
const pad = (n) => String(n).padStart(2, '0');

function findName(line) {
  const f = fuzzy(line);
  const insulin = INSULINS.find(([k]) => f.includes(k));
  if (insulin) return { name: insulin[1], insulinType: insulin[2], insulin: true };
  const tab = TABLETS.find(([k]) => f.includes(k));
  if (tab) return { name: tab[1] };
  // Not in the dictionary: take the word after "Tab." / "Cap." / "Inj.".
  const m = PREFIX.test(line) ? line.replace(PREFIX, '').match(/^[A-Za-z][A-Za-z-]+/) : null;
  if (m && !STOP_WORDS.has(m[0].toLowerCase())) return { name: m[0][0].toUpperCase() + m[0].slice(1).toLowerCase() };
  return null;
}

/** Dose times from timing words on a line, or null if it says nothing about timing. */
export function timesFrom(text) {
  const t = text.toLowerCase();
  const grid = t.match(/\b([0-2])\s*-\s*([0-2])\s*-\s*([0-2])\b/);
  if (grid) {
    const out = [['08:00', grid[1]], ['14:00', grid[2]], ['21:00', grid[3]]].filter(([, n]) => n !== '0').map(([h]) => h);
    if (out.length) return out;
  }
  const clock = [...t.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/g)].map(([, h, m = '00', ap]) => {
    const hour = (Number(h) % 12) + (ap === 'pm' ? 12 : 0);
    return `${pad(hour)}:${m}`;
  });
  if (clock.length) return [...new Set(clock)].sort();
  if (/\b(qid|qds|four times)\b/.test(t)) return ['08:00', '12:00', '16:00', '20:00'];
  if (/\b(tds|tid|thrice|three times)\b/.test(t)) return ['08:00', '14:00', '20:00'];
  if (/\b(bd|bid|twice)\b/.test(t)) return ['08:00', '20:00'];
  if (/\b(hs|bedtime|night)\b/.test(t)) return ['21:00'];
  if (/\blunch\b/.test(t)) return ['13:00'];
  if (/\b(dinner|supper)\b/.test(t)) return ['20:00'];
  if (/\b(od|once|daily|morning|breakfast)\b/.test(t)) return ['08:00'];
  return null;
}

function durationDays(text) {
  const m = text.match(/(?:\bfor|\bx|×|\*)\s*(\d{1,3})\s*(days?|weeks?|wks?|months?)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit.startsWith('w') ? n * 7 : unit.startsWith('m') ? n * 30 : n;
}

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Prescription text → { doctorName?, startDate?, endDate?, items: [...] } in the shape
 * PrescriptionForm's `initial` uses.
 */
export function parsePrescription(text, { today }) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = { items: [] };

  const doc = String(text || '').match(/\bDr\.?[ \t]+([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,2})/);
  if (doc) out.doctorName = `Dr. ${doc[1]}`;

  lines.forEach((line, i) => {
    const found = findName(line);
    if (!found) return;
    const next = lines[i + 1] && !findName(lines[i + 1]) ? lines[i + 1] : '';
    const lower = line.toLowerCase();
    const form = found.insulin || /^(?:\d+[.)]\s*)?inj/i.test(line) || /\binsulin\b/.test(lower) ? 'insulin'
      : /^(?:\d+[.)]\s*)?cap/i.test(line) ? 'capsule' : 'tablet';
    const item = { name: found.name, form };
    const strength = line.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml)\b/i);
    if (strength) item.strength = `${strength[1]} ${strength[2].toLowerCase()}`;
    if (form === 'insulin') {
      item.insulinType = found.insulinType || 'rapid';
      const units = line.match(/(\d+(?:\.\d+)?)\s*(units?|iu|u)\b/i);
      if (units) item.units = Number(units[1]);
      delete item.strength;
    } else {
      item.doseText = form === 'capsule' ? '1 capsule' : '1 tablet';
    }
    item.times = timesFrom(line) || (next && timesFrom(next)) || ['08:00'];
    out.items.push(item);
    const days = durationDays(line) || (next && durationDays(next));
    if (days && !out.endDate) {
      out.startDate = today;
      out.endDate = addDays(today, days - 1);
    }
  });
  return out;
}
