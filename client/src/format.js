export const STATUS_LABEL = {
  pending: 'Upcoming',
  taken: 'Taken',
  taken_late: 'Taken late',
  skipped: 'Skipped',
  snoozed: 'Snoozed',
  unconfirmed: 'Not answered',
};

export const SKIP_REASONS = [
  ['forgot', 'Forgot'],
  ['felt_fine', 'Felt fine'],
  ['side_effects', 'Side effects'],
  ['ran_out', 'Ran out'],
  ['busy', 'Busy'],
  ['other', 'Other'],
];

export const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const localDate = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};

export function amount(medicine) {
  if (medicine.form === 'insulin') return `${medicine.units} units${medicine.insulinType ? ` · ${medicine.insulinType === 'long' ? 'long-acting' : 'rapid'}` : ''}`;
  return [medicine.strength, medicine.doseText].filter(Boolean).join(' · ');
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export const isDue = (dose, now = Date.now()) =>
  (dose.status === 'pending' && new Date(dose.scheduledAt).getTime() <= now)
  || (dose.status === 'snoozed' && dose.snoozedUntil && new Date(dose.snoozedUntil).getTime() <= now);
export const PERSONAL_MIN_DAYS = 14;
