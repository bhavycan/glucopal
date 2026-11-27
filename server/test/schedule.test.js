import { describe, it, expect } from 'vitest';
import { buildSchedule } from '../src/schedule.js';

describe('buildSchedule', () => {
  it('builds twice-daily doses in the user time zone', () => {
    const out = buildSchedule(
      { times: ['08:00', '21:00'], startDate: '2026-01-01', endDate: '2026-01-03', timezone: 'Asia/Kolkata' },
      '2025-12-01T00:00:00Z', '2026-02-01T00:00:00Z',
    );
    expect(out).toHaveLength(6);
    expect(out[0]).toBe('2026-01-01T02:30:00.000Z');
    expect(out[5]).toBe('2026-01-03T15:30:00.000Z');
  });

  it('keeps local wall-clock time across a DST change', () => {
    const out = buildSchedule(
      { times: ['08:00'], startDate: '2026-03-07', endDate: '2026-03-09', timezone: 'America/New_York' },
      '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
    );
    expect(out).toEqual(['2026-03-07T13:00:00.000Z', '2026-03-08T12:00:00.000Z', '2026-03-09T12:00:00.000Z']);
  });

  it('only returns instants inside the requested window', () => {
    const out = buildSchedule(
      { times: ['08:00', '21:00'], startDate: '2026-01-01', endDate: '2026-01-10', timezone: 'UTC' },
      '2026-01-05T00:00:00Z', '2026-01-06T00:00:00Z',
    );
    expect(out).toEqual(['2026-01-05T08:00:00.000Z', '2026-01-05T21:00:00.000Z']);
  });
});
