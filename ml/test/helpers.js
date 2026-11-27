import { simulatePatient } from '../src/sim/patient.js';
import { simToHistory } from '../src/history.js';

export const T2_MEDS = [
  { name: 'Metformin', form: 'tablet', doseText: '1 tablet', times: ['08:00', '21:00'] },
  { name: 'Glimepiride', form: 'tablet', doseText: '1 tablet', times: ['08:00'] },
];
export const T1_MEDS = [
  { name: 'Glargine', form: 'insulin', insulinType: 'long', units: 18, times: ['22:00'] },
  { name: 'Aspart', form: 'insulin', insulinType: 'rapid', units: 6, times: ['08:00', '13:00', '20:00'] },
];

export function patient({ type = 'type2', days = 90, seed = 1, habits = {}, startDate = '2026-01-01' } = {}) {
  const medicines = type === 'type1' ? T1_MEDS : T2_MEDS;
  const sim = simulatePatient({ diabetesType: type, days, startDate, timezone: 'UTC', seed, medicines, habits });
  return simToHistory(sim, { medicines, diabetesType: type, timezone: 'UTC' });
}
