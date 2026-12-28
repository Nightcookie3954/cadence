import { describe, expect, it } from 'vitest';
import {
  MAX_BREAK_MINUTES,
  MAX_FOCUS_MINUTES,
  MAX_ROUNDS,
  MIN_BREAK_MINUTES,
  MIN_FOCUS_MINUTES,
  MIN_ROUNDS,
  formatEndLabel,
  formatEndTime,
  parseBreakDuration,
  parseCustomDuration,
  parseRounds,
} from './focusDuration';

describe('parseCustomDuration', () => {
  it('accepts whole minutes within 5-180', () => {
    expect(parseCustomDuration('5')).toBe(5);
    expect(parseCustomDuration(' 42 ')).toBe(42);
    expect(parseCustomDuration('180')).toBe(180);
  });

  it('rejects values outside the range and non-whole input', () => {
    expect(parseCustomDuration('')).toBeNull();
    expect(parseCustomDuration('4')).toBeNull();
    expect(parseCustomDuration(`${MAX_FOCUS_MINUTES + 1}`)).toBeNull();
    expect(parseCustomDuration(`${MIN_FOCUS_MINUTES - 1}`)).toBeNull();
    expect(parseCustomDuration('12.5')).toBeNull();
    expect(parseCustomDuration('abc')).toBeNull();
    expect(parseCustomDuration('-30')).toBeNull();
    expect(parseCustomDuration('1e2')).toBeNull();
  });
});

describe('parseBreakDuration', () => {
  it('accepts whole minutes within 1-60', () => {
    expect(parseBreakDuration('1')).toBe(1);
    expect(parseBreakDuration(' 5 ')).toBe(5);
    expect(parseBreakDuration('60')).toBe(60);
  });

  it('rejects values outside the range and non-whole input', () => {
    expect(parseBreakDuration('')).toBeNull();
    expect(parseBreakDuration('0')).toBeNull();
    expect(parseBreakDuration(`${MAX_BREAK_MINUTES + 1}`)).toBeNull();
    expect(parseBreakDuration(`${MIN_BREAK_MINUTES - 1}`)).toBeNull();
    expect(parseBreakDuration('2.5')).toBeNull();
    expect(parseBreakDuration('five')).toBeNull();
    expect(parseBreakDuration('-5')).toBeNull();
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

describe('formatEndTime', () => {
  it('formats the local end time with zero-padded hours and minutes', () => {
    const start = new Date(2026, 11, 17, 16, 10, 0, 0).getTime();
    expect(formatEndTime(start, 30)).toBe('16:40');
    expect(formatEndTime(start, 180)).toBe('19:10');
  });

  it('wraps around midnight', () => {
    const start = new Date(2026, 11, 17, 23, 30, 0, 0).getTime();
    expect(formatEndTime(start, 45)).toBe('00:15');
  });
});

describe('formatEndLabel', () => {
  it('uses a plain clock time on the same day', () => {
    const start = new Date(2026, 11, 17, 16, 10, 0, 0).getTime();
    expect(formatEndLabel(start, 30)).toBe('Ends at 16:40');
  });

  it('says tomorrow when the plan crosses midnight', () => {
    const start = new Date(2026, 11, 17, 23, 30, 0, 0).getTime();
    expect(formatEndLabel(start, 45)).toBe('Ends tomorrow at 00:15');
  });

  it('includes the date for longer plans', () => {
    const start = new Date(2026, 11, 30, 22, 0, 0, 0).getTime();
    expect(formatEndLabel(start, 26 * 60)).toBe('Ends 1 Jan at 00:00');
  });
});
