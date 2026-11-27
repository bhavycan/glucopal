import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DateTime } from 'luxon';

/*
 * UCI "Diabetes" dataset (Michael Kahn, UCI Machine Learning Repository id 34, CC BY 4.0).
 * 70 type 1 patients; each line: MM-DD-YYYY <tab> HH:MM <tab> code <tab> value.
 */
const MEDICINES = [
  { id: 1, name: 'Regular insulin', form: 'insulin', insulinType: 'rapid', units: null, times: [] },
  { id: 2, name: 'NPH insulin', form: 'insulin', insulinType: 'long', units: null, times: [] },
  { id: 3, name: 'UltraLente insulin', form: 'insulin', insulinType: 'long', units: null, times: [] },
];
const DOSE_CODES = { 33: 1, 34: 2, 35: 3 };
const GLUCOSE_CONTEXT = { 48: 'other', 57: 'other', 58: 'fasting', 59: 'after_meal', 60: 'before_meal', 61: 'after_meal', 62: 'before_meal', 63: 'after_meal', 64: 'before_meal' };
const MEAL_CARBS = { 66: 'medium', 67: 'high', 68: 'low' };
const EXERCISE_MIN = { 69: 30, 70: 60, 71: 10 };

export function parseUci(text, { patientId = 0 } = {}) {
  const doses = [];
  const glucose = [];
  const days = new Map();
  const day = (d) => { if (!days.has(d)) days.set(d, {}); return days.get(d); };
  let doseId = patientId * 100000;

  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\t+/);
    if (parts.length < 4) continue;
    const [date, time, codeStr, valueStr] = parts;
    const at = DateTime.fromFormat(`${date} ${time}`, 'MM-dd-yyyy H:mm', { zone: 'utc' });
    const code = Number(codeStr);
    if (!at.isValid || !Number.isInteger(code)) continue;
    const iso = at.toISO();
    const isoDate = at.toISODate();
    if (DOSE_CODES[code]) {
      doses.push({ id: ++doseId, medicineId: DOSE_CODES[code], scheduledAt: iso, status: 'taken', respondedAt: iso });
    } else if (GLUCOSE_CONTEXT[code]) {
      if (!/^\d+(\.\d+)?$/.test(valueStr)) continue;
      const mgDl = Number(valueStr);
      if (mgDl < 20 || mgDl > 600) continue;
      glucose.push({ measuredAt: iso, mgDl, context: GLUCOSE_CONTEXT[code] });
    } else if (code === 65) {
      day(isoDate).shaky = true;
    } else if (MEAL_CARBS[code]) {
      day(isoDate).carbs_level = MEAL_CARBS[code];
    } else if (EXERCISE_MIN[code]) {
      day(isoDate).exercise_minutes = (day(isoDate).exercise_minutes || 0) + EXERCISE_MIN[code];
    }
  }
  const byTime = (k) => (a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0);
  return {
    user: { diabetesType: 'type1', timezone: 'UTC' },
    medicines: MEDICINES.map((m) => ({ ...m })),
    doses: doses.sort(byTime('scheduledAt')),
    glucose: glucose.sort(byTime('measuredAt')),
    checkins: [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, answers]) => ({ date, answers })),
    micro: [],
    source: `uci-${patientId}`,
  };
}

/** All `data-NN` files in `dir` (the extracted UCI folder). Missing folder → []. */
export function loadUciDir(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^data-\d+$/.test(f))
    .sort()
    .map((f) => parseUci(readFileSync(join(dir, f), 'utf8'), { patientId: Number(f.slice(5)) }));
}
