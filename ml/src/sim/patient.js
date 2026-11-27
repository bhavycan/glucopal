import { DateTime } from 'luxon';
import { mulberry32, tools } from './random.js';

/*
 * Virtual diabetes patient, simulated in 15-minute steps. The glucose model is deliberately simple
 * so it fits on one slide:
 *
 *   target  = baseline + uncovered * (1 - medicine coverage) - exercise effect
 *   glucose += pull * (target - glucose)        // body drifts toward the target
 *            + meal carbs absorbed this step     // food pushes it up
 *            - rapid insulin acting this step    // mealtime insulin pulls it down
 *            - sulfonylurea effect w/o food      // tablets like glimepiride can cause lows
 *            + noise
 *
 * Medicine coverage rises when a dose is taken and decays over time, so missed doses
 * leave glucose higher for hours afterwards (e.g. a missed evening tablet → high fasting reading).
 */

const STEP_MIN = 15;
const STEPS_PER_DAY = (24 * 60) / STEP_MIN;

const READINGS = {
  type2: [['07:30', 'fasting'], ['10:30', 'after_meal'], ['15:30', 'after_meal'], ['22:30', 'bedtime']],
  type1: [['07:30', 'fasting'], ['10:30', 'after_meal'], ['13:00', 'before_meal'], ['15:30', 'after_meal'], ['19:45', 'before_meal'], ['23:00', 'bedtime']],
};
const MEALS = [['08:30', 55], ['13:30', 65], ['20:30', 70]]; // time, mean carbs (g)
const SKIP_REASON_WEIGHTS = [['forgot', 0.45], ['busy', 0.2], ['felt_fine', 0.12], ['side_effects', 0.08], ['ran_out', 0.07], ['other', 0.08]];

const PHYS = {
  type2: { baseline: 95, uncovered: 85, pull: 0.1, carbRise: 1.3, startG: 130 },
  type1: { baseline: 95, uncovered: 160, pull: 0.06, carbRise: 2.4, startG: 140 },
};

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function weightedPick(t, pairs) {
  let r = t.rng() * pairs.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; }
  return pairs[pairs.length - 1][0];
}

export function simulatePatient({ diabetesType, days, startDate, timezone = 'UTC', seed = 1, medicines, habits = {} }) {
  const t = tools(mulberry32(seed));
  const h = { baseMissRate: 0.05, weekendMissBoost: 0, eveningMissBoost: 0, stressMissBoost: 0, lateRate: 0.1, ...habits };
  const phys = PHYS[diabetesType];
  const doses = [];
  const glucose = [];
  const checkins = [];

  let g = phys.startG;
  let coverage = 0.8; // 0..1 how well basal medicine (tablets / long insulin) is covering
  let lastSleep = 7;

  for (let day = 0; day < days; day++) {
    const date = DateTime.fromISO(startDate, { zone: timezone }).plus({ days: day });
    const weekend = date.weekday === 5 || date.weekday === 6; // Fri, Sat
    const stress = t.clamp(Math.round(t.normal(weekend ? 2.2 : 3, 1)), 1, 5);
    const sleep = t.clamp(Math.round(t.normal(weekend ? 6.4 : 7, 1.1) * 2) / 2, 3, 11);
    const exercise = t.chance(0.45) ? Math.round(t.between(15, 60)) : 0;
    const exerciseAt = minutesOf('18:00');

    // Meals for the day (lunch is skipped more on busy days).
    const meals = MEALS.map(([hhmm, carbs], i) => {
      const skip = i === 1 ? t.chance(stress >= 4 ? 0.25 : 0.08) : t.chance(0.04);
      return { min: minutesOf(hhmm) + Math.round(t.normal(0, 20)), carbs: skip ? 0 : t.clamp(t.normal(carbs, 18), 15, 140) };
    });

    // Dose outcomes for the day.
    const dayDoses = [];
    for (const med of medicines) {
      for (const hhmm of med.times) {
        const min = minutesOf(hhmm);
        const evening = min >= 18 * 60;
        let p = h.baseMissRate + (weekend ? h.weekendMissBoost : 0) + (evening ? h.eveningMissBoost : 0)
          + (stress >= 4 ? h.stressMissBoost : 0) + (lastSleep < 6 ? 0.06 : 0);
        p = t.clamp(p, 0, 0.9);
        const scheduled = date.startOf('day').plus({ minutes: min });
        const missed = t.chance(p);
        let status;
        let respondedAt = null;
        let skipReason = null;
        let takenMin = null;
        if (missed) {
          if (t.chance(0.7)) {
            status = 'skipped';
            skipReason = weightedPick(t, SKIP_REASON_WEIGHTS);
            respondedAt = scheduled.plus({ minutes: Math.round(t.between(5, 50)) });
          } else status = 'unconfirmed';
        } else {
          const late = t.chance(h.lateRate);
          const delay = late ? Math.round(t.between(65, 160)) : Math.round(Math.abs(t.normal(8, 12)));
          status = late ? 'taken_late' : 'taken';
          respondedAt = scheduled.plus({ minutes: delay });
          takenMin = min + delay;
        }
        const dose = { medicineName: med.name, scheduledAt: scheduled.toUTC().toISO(), status, respondedAt: respondedAt?.toUTC().toISO() ?? null, skipReason };
        doses.push(dose);
        dayDoses.push({ med, takenMin });
      }
    }

    // Glucose, step by step.
    const readTimes = new Map(READINGS[diabetesType].map(([hhmm, ctx]) => [Math.floor(minutesOf(hhmm) / STEP_MIN), ctx]));
    let minG = Infinity;
    let sumG = 0;
    for (let s = 0; s < STEPS_PER_DAY; s++) {
      const m = s * STEP_MIN;
      // Basal coverage: decays, jumps when a tablet / long insulin is taken.
      coverage *= diabetesType === 'type1' ? 0.992 : 0.986;
      let rapid = 0;
      let sulfonylurea = 0;
      for (const { med, takenMin } of dayDoses) {
        if (takenMin == null) continue;
        const since = m - takenMin;
        if (since >= 0 && since < STEP_MIN) {
          if (med.form !== 'insulin' || med.insulinType === 'long') coverage = Math.min(1, coverage + (med.form === 'insulin' ? 0.9 : 0.55));
        }
        if (med.form === 'insulin' && med.insulinType === 'rapid' && since >= 0 && since < 180) rapid += (med.units * 30) / (180 / STEP_MIN);
        if (/glimepiride|glipizide|gliclazide/i.test(med.name) && since >= 0 && since < 480) sulfonylurea += 0.9;
      }
      let carbsNow = 0;
      let fedRecently = false;
      for (const meal of meals) {
        const since = m - meal.min;
        if (since >= 0 && since < 150) carbsNow += (meal.carbs * phys.carbRise) / (150 / STEP_MIN);
        if (meal.carbs > 0 && since >= -60 && since < 240) fedRecently = true;
      }
      const exerciseEffect = exercise && m >= exerciseAt && m < exerciseAt + 150 ? exercise * 0.5 : 0;
      const target = phys.baseline + phys.uncovered * (1 - coverage) - exerciseEffect;
      g += phys.pull * (target - g) + carbsNow - rapid - (fedRecently ? 0 : sulfonylurea * 6) + t.normal(0, 2);
      g = t.clamp(g, 40, 400);
      minG = Math.min(minG, g);
      sumG += g;
      if (readTimes.has(s)) {
        glucose.push({
          measuredAt: date.startOf('day').plus({ minutes: m + Math.round(t.between(0, 10)) }).toUTC().toISO(),
          mgDl: Math.round(t.clamp(g + t.normal(0, 6), 40, 400)),
          context: readTimes.get(s),
        });
      }
    }
    const meanG = sumG / STEPS_PER_DAY;

    // Check-in (most days), answers correlated with the day.
    if (t.chance(0.85)) {
      const high = meanG > 180;
      const low = minG < 70;
      const answers = {
        mood: t.clamp(Math.round(t.normal(4 - (high ? 0.8 : 0) - (low ? 0.8 : 0) - (stress >= 4 ? 0.6 : 0), 0.8)), 1, 5),
        energy: t.clamp(Math.round(t.normal(3.6 - (sleep < 6 ? 1 : 0) - (high ? 0.6 : 0), 0.8)), 1, 5),
        stress,
        sleep_hours: sleep,
        sleep_quality: t.clamp(Math.round(t.normal(sleep >= 7 ? 4 : 2.6, 0.8)), 1, 5),
        thirst: t.chance(high ? 0.7 : 0.1),
        frequent_urination: t.chance(high ? 0.6 : 0.08),
        shaky: t.chance(low ? 0.8 : 0.05),
        dizzy: t.chance(low ? 0.6 : 0.05),
        blurred_vision: t.chance(meanG > 220 ? 0.4 : 0.03),
        fatigue: t.chance(high || sleep < 6 ? 0.6 : 0.15),
        meals_count: meals.filter((x) => x.carbs > 0).length,
        carbs_level: (() => { const c = meals.reduce((s, x) => s + x.carbs, 0); return c > 230 ? 'high' : c < 150 ? 'low' : 'medium'; })(),
        exercise_minutes: exercise,
      };
      if (diabetesType === 'type1') {
        answers.insulin_site_issue = t.chance(0.05);
        answers.hypo_episode = low;
      } else {
        answers.side_effects = t.chance(0.06) ? 'stomach' : 'none';
      }
      checkins.push({ date: date.toISODate(), answers });
    }
    lastSleep = sleep;
  }
  return { doses, checkins, glucose };
}
