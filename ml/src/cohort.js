import { simulatePatient } from './sim/patient.js';
import { simToHistory } from './history.js';
import { mulberry32, tools } from './sim/random.js';

const T2_PLANS = [
  [{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '21:00'] }, { name: 'Glimepiride', form: 'tablet', strength: '1 mg', doseText: '1 tablet', times: ['08:00'] }],
  [{ name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet', times: ['08:00', '14:00', '21:00'] }],
  [{ name: 'Metformin', form: 'tablet', strength: '1000 mg', doseText: '1 tablet', times: ['20:00'] }, { name: 'Sitagliptin', form: 'tablet', strength: '100 mg', doseText: '1 tablet', times: ['08:00'] }],
];
const T1_PLANS = [
  [{ name: 'Insulin glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] }, { name: 'Insulin aspart', form: 'insulin', insulinType: 'rapid', units: 6, times: ['08:00', '13:00', '20:00'] }],
  [{ name: 'Insulin detemir', form: 'insulin', insulinType: 'long', units: 12, times: ['08:00', '21:00'] }, { name: 'Insulin lispro', form: 'insulin', insulinType: 'rapid', units: 5, times: ['08:30', '13:30', '19:30'] }],
];

/** A reproducible group of virtual patients with different habits (the simulated part of pre-training). */
export function virtualCohort({ n = 40, days = 90, seed = 2026, startDate = '2026-01-01' } = {}) {
  const t = tools(mulberry32(seed));
  const out = [];
  for (let i = 0; i < n; i++) {
    const diabetesType = i % 2 === 0 ? 'type2' : 'type1';
    const plans = diabetesType === 'type1' ? T1_PLANS : T2_PLANS;
    const medicines = plans[Math.floor(t.rng() * plans.length)];
    const habits = {
      baseMissRate: t.between(0.02, 0.12),
      weekendMissBoost: t.between(0, 0.25),
      eveningMissBoost: t.between(0, 0.25),
      stressMissBoost: t.between(0, 0.15),
      lateRate: t.between(0.05, 0.2),
    };
    const sim = simulatePatient({ diabetesType, days, startDate, timezone: 'UTC', seed: seed * 1000 + i, medicines, habits });
    out.push(simToHistory(sim, { medicines, diabetesType, timezone: 'UTC' }));
  }
  return out;
}
