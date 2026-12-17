import { describe, expect, it } from 'vitest';
import {
  MAX_FOCUS_MINUTES,
  MIN_FOCUS_MINUTES,
  formatEndTime,
  parseCustomDuration,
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
