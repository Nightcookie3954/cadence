import { describe, expect, it } from 'vitest';
import {
  MAX_BREAK_SECONDS,
  MAX_FOCUS_SECONDS,
  MAX_ROUNDS,
  MIN_ROUNDS,
  formatDuration,
  formatEndLabel,
  parseBreakDuration,
  parseCustomDuration,
  parseRounds,
} from './focusDuration';

describe('parseCustomDuration', () => {
  it('accepts minutes + seconds from 1 second up to 180:00, with no 5-minute floor', () => {
    expect(parseCustomDuration('0', '1')).toBe(1);
    expect(parseCustomDuration('0', '30')).toBe(30);
    expect(parseCustomDuration('4', '59')).toBe(4 * 60 + 59);
    expect(parseCustomDuration('5', '0')).toBe(300);
    expect(parseCustomDuration(' 42 ', ' 15 ')).toBe(42 * 60 + 15);
    expect(parseCustomDuration('180', '0')).toBe(MAX_FOCUS_SECONDS);
    expect(parseCustomDuration('30', '')).toBe(30 * 60);
    expect(parseCustomDuration('0', '45')).toBe(45);
  });

  it('rejects empty/zero totals, out-of-range values and non-whole input', () => {
    expect(parseCustomDuration('0', '0')).toBeNull();
    expect(parseCustomDuration('', '')).toBeNull();
    expect(parseCustomDuration('180', '1')).toBeNull();
    expect(parseCustomDuration('181', '0')).toBeNull();
    expect(parseCustomDuration('0', '60')).toBeNull();
    expect(parseCustomDuration('1', '-1')).toBeNull();
    expect(parseCustomDuration('12.5', '0')).toBeNull();
    expect(parseCustomDuration('abc', '0')).toBeNull();
    expect(parseCustomDuration('1', '2.5')).toBeNull();
    expect(parseCustomDuration('-1', '0')).toBeNull();
    expect(parseCustomDuration('1e2', '0')).toBeNull();
  });
});

describe('parseBreakDuration', () => {
  it('accepts minutes + seconds from 1 second up to 60:00', () => {
    expect(parseBreakDuration('0', '1')).toBe(1);
    expect(parseBreakDuration('0', '5')).toBe(5);
    expect(parseBreakDuration('1', '0')).toBe(60);
    expect(parseBreakDuration(' 5 ', ' 30 ')).toBe(5 * 60 + 30);
    expect(parseBreakDuration('60', '0')).toBe(MAX_BREAK_SECONDS);
  });

  it('rejects empty/zero totals, out-of-range values and non-whole input', () => {
    expect(parseBreakDuration('0', '0')).toBeNull();
    expect(parseBreakDuration('', '')).toBeNull();
    expect(parseBreakDuration('60', '1')).toBeNull();
    expect(parseBreakDuration('61', '0')).toBeNull();
    expect(parseBreakDuration('0', '60')).toBeNull();
    expect(parseBreakDuration('2.5', '0')).toBeNull();
    expect(parseBreakDuration('five', '0')).toBeNull();
    expect(parseBreakDuration('-5', '0')).toBeNull();
  });
});

describe('parseRounds', () => {
  it('accepts whole repeats within 1-99', () => {
    expect(parseRounds('1')).toBe(1);
    expect(parseRounds(' 4 ')).toBe(4);
    expect(parseRounds('99')).toBe(99);
  });

  it('rejects values outside the range and non-whole input', () => {
    expect(parseRounds('')).toBeNull();
    expect(parseRounds('0')).toBeNull();
    expect(parseRounds(`${MAX_ROUNDS + 1}`)).toBeNull();
    expect(parseRounds(`${MIN_ROUNDS - 1}`)).toBeNull();
    expect(parseRounds('3.5')).toBeNull();
    expect(parseRounds('many')).toBeNull();
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes and hours without losing leftover seconds', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(1)).toBe('1 s');
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(60)).toBe('1 min');
    expect(formatDuration(90)).toBe('1 min 30 s');
    expect(formatDuration(45 * 60)).toBe('45 min');
    expect(formatDuration(60 * 60)).toBe('1 h');
    expect(formatDuration(95 * 60)).toBe('1 h 35 min');
    expect(formatDuration(65 * 60 + 10)).toBe('1 h 5 min 10 s');
  });
});

describe('formatEndLabel', () => {
  it('uses a plain clock time on the same day', () => {
    const start = new Date(2026, 11, 17, 16, 10, 0, 0).getTime();
    expect(formatEndLabel(start, 30 * 60)).toBe('Ends at 16:40');
    expect(formatEndLabel(start, 30)).toBe('Ends at 16:10');
  });

  it('says tomorrow when the plan crosses midnight', () => {
    const start = new Date(2026, 11, 17, 23, 30, 0, 0).getTime();
    expect(formatEndLabel(start, 45 * 60)).toBe('Ends tomorrow at 00:15');
  });

  it('includes the date for longer plans', () => {
    const start = new Date(2026, 11, 30, 22, 0, 0, 0).getTime();
    expect(formatEndLabel(start, 26 * 60 * 60)).toBe('Ends 1 Jan at 00:00');
  });
});
