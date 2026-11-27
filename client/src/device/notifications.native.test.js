import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LocalNotifications } from '@capacitor/local-notifications';
import { api } from '../api.js';
import { isNative } from './platform.js';
import { enable, notificationStatus, syncDoseReminders, initNativeNotifications } from './notifications.js';

vi.mock('./platform.js', () => ({ isNative: vi.fn() }));
vi.mock('../api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    requestPermissions: vi.fn(), checkPermissions: vi.fn(), schedule: vi.fn(), getPending: vi.fn(), cancel: vi.fn(), addListener: vi.fn(),
  },
}));

const NOW = new Date('2026-11-27T10:00:00Z');
const med = { id: 1, name: 'Metformin', form: 'tablet', strength: '500 mg', doseText: '1 tablet' };
const dose = (id, iso, status = 'pending', extra = {}) => ({ id, medicine: med, scheduledAt: iso, status, ...extra });

describe('reminders in the Android app', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNative.mockReturnValue(true);
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    LocalNotifications.getPending.mockResolvedValue({ notifications: [{ id: 7, extra: { glucopal: true } }, { id: 99, extra: {} }] });
  });

  it('asks Android for permission', async () => {
    LocalNotifications.requestPermissions.mockResolvedValue({ display: 'granted' });
    expect(await enable()).toBe('granted');
    expect(notificationStatus()).toBe('granted');
  });

  it('reports a refusal without throwing', async () => {
    LocalNotifications.requestPermissions.mockResolvedValue({ display: 'denied' });
    expect(await enable()).toBe('denied');
    expect(notificationStatus()).toBe('denied');
  });

  it('replaces old reminders with one per upcoming dose', async () => {
    api.mockResolvedValue([
      dose(1, '2026-11-27T08:00:00Z'), // already past
      dose(2, '2026-11-27T21:00:00Z'),
      dose(3, '2026-11-28T08:00:00Z', 'taken'), // answered
      dose(4, '2026-11-27T09:50:00Z', 'snoozed', { snoozedUntil: '2026-11-27T10:05:00Z' }),
    ]);
    const n = await syncDoseReminders(NOW);
    expect(n).toBe(2);
    expect(api.mock.calls[0][0]).toMatch(/^\/api\/doses\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
    expect(LocalNotifications.cancel).toHaveBeenCalledWith({ notifications: [{ id: 7 }] });
    expect(LocalNotifications.cancel.mock.invocationCallOrder[0]).toBeLessThan(LocalNotifications.schedule.mock.invocationCallOrder[0]);
    const { notifications } = LocalNotifications.schedule.mock.calls[0][0];
    expect(notifications.map((x) => [x.id, x.schedule.at.toISOString()])).toEqual([[2, '2026-11-27T21:00:00.000Z'], [4, '2026-11-27T10:05:00.000Z']]);
    expect(notifications[0]).toMatchObject({ title: 'Time for Metformin', body: '500 mg · 1 tablet · Did you take it?', extra: { doseId: 2, glucopal: true } });
  });

  it('schedules nothing when notifications are not allowed', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'denied' });
    api.mockResolvedValue([dose(2, '2026-11-27T21:00:00Z')]);
    expect(await syncDoseReminders(NOW)).toBe(0);
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it('does nothing on the web', async () => {
    isNative.mockReturnValue(false);
    expect(await syncDoseReminders(NOW)).toBe(0);
    expect(api).not.toHaveBeenCalled();
  });

  it('opens the dose when a reminder is tapped', async () => {
    const open = vi.fn();
    await initNativeNotifications(open);
    const [event, handler] = LocalNotifications.addListener.mock.calls[0];
    expect(event).toBe('localNotificationActionPerformed');
    handler({ notification: { extra: { doseId: 2, glucopal: true } } });
    expect(open).toHaveBeenCalledWith(2);
    expect(notificationStatus()).toBe('granted');
  });
});
