import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  addYears,
  diffDays,
  dueTimestamp,
  formatClock,
  formatFriendly,
  formatMinutes,
  formatShort,
  isDateStr,
  isValidTime,
  relativeDayLabel,
  startOfWeek,
  toDateStr,
  todayStr,
  weekdayLong,
} from './dates';

describe('date strings', () => {
  it('round-trips a local date', () => {
    const d = new Date(2026, 11, 17, 15, 30);
    expect(toDateStr(d)).toBe('2026-12-17');
    expect(todayStr(d)).toBe('2026-12-17');
  });

  it('validates real calendar dates only', () => {
    expect(isDateStr('2026-12-17')).toBe(true);
    expect(isDateStr('2028-02-29')).toBe(true);
    expect(isDateStr('2026-02-29')).toBe(false);
    expect(isDateStr('2026-13-01')).toBe(false);
    expect(isDateStr('17-12-2026')).toBe(false);
    expect(isDateStr(null)).toBe(false);
  });

  it('validates times', () => {
    expect(isValidTime('09:05')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('9:05')).toBe(false);
    expect(isValidTime('')).toBe(false);
  });
});

describe('arithmetic', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-12-17', -17)).toBe('2026-11-30');
  });

  it('clamps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-12-15', 12)).toBe('2027-12-15');
  });

  it('handles leap-day anniversaries', () => {
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28');
    expect(addYears('2028-02-29', 4)).toBe('2032-02-29');
  });

  it('computes whole-day differences regardless of DST', () => {
    expect(diffDays('2026-12-17', '2026-12-17')).toBe(0);
    expect(diffDays('2026-12-18', '2026-12-17')).toBe(1);
    expect(diffDays('2026-12-17', '2027-01-01')).toBe(-15);
    // Spans the spring DST switch in Europe.
    expect(diffDays('2026-03-30', '2026-03-28')).toBe(2);
  });

  it('finds the Monday that starts the week', () => {
    // 2026-12-17 is a Thursday.
    expect(weekdayLong('2026-12-17')).toBe('Thursday');
    expect(startOfWeek('2026-12-17')).toBe('2026-12-14');
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14');
    // Sunday belongs to the week that started the Monday before.
    expect(weekdayLong('2026-12-20')).toBe('Sunday');
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14');
  });
});

describe('due timestamps', () => {
  it('uses the given local time', () => {
    const ts = dueTimestamp('2026-12-17', '14:30');
    const d = new Date(ts);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 11, 17, 14, 30,
    ]);
  });

  it('defaults date-only items to 09:00 local time', () => {
    const d = new Date(dueTimestamp('2026-12-17', null));
    expect(d.getHours()).toBe(9);
    expect(d.getMinutes()).toBe(0);
  });
});

describe('formatting', () => {
  const today = '2026-12-17';

  it('formats friendly labels', () => {
    expect(formatFriendly('2026-12-17', today)).toBe('Today');
    expect(formatFriendly('2026-12-18', today)).toBe('Tomorrow');
    expect(formatFriendly('2026-12-16', today)).toBe('Yesterday');
    expect(formatFriendly('2026-12-20', today)).toBe('Sunday');
    expect(formatFriendly('2026-12-24', today)).toBe('Thu 24 Dec');
    expect(formatFriendly('2027-01-05', today)).toBe('Tue 5 Jan 2027');
  });

  it('formats short dates with an optional reference year', () => {
    expect(formatShort('2026-12-17', 2026)).toBe('17 Dec');
    expect(formatShort('2027-01-05', 2026)).toBe('5 Jan 2027');
  });

  it('formats relative day labels', () => {
    expect(relativeDayLabel('2026-12-17', today)).toBe('today');
    expect(relativeDayLabel('2026-12-18', today)).toBe('tomorrow');
    expect(relativeDayLabel('2026-12-29', today)).toBe('in 12 days');
    expect(relativeDayLabel('2026-12-15', today)).toBe('2 days ago');
  });

  it('formats duration and clock values', () => {
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(0.5)).toBe('30 s');
    expect(formatMinutes(1.5)).toBe('1 min 30 s');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(95)).toBe('1 h 35 min');
    expect(formatMinutes(65.25)).toBe('1 h 5 min 15 s');
    expect(formatClock(1500)).toBe('25:00');
    expect(formatClock(65)).toBe('01:05');
    expect(formatClock(-3)).toBe('00:00');
  });
});
