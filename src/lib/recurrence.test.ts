import { describe, expect, it } from 'vitest';
import { advanceOnce, describeRecurrence, nextOccurrence } from './recurrence';
import type { Recurrence } from '../types';

const daily: Recurrence = { unit: 'day', interval: 1 };
const weekly: Recurrence = { unit: 'week', interval: 1 };
const biweekly: Recurrence = { unit: 'week', interval: 2 };
const monthly: Recurrence = { unit: 'month', interval: 1 };
const quarterly: Recurrence = { unit: 'month', interval: 3 };
const halfYearly: Recurrence = { unit: 'month', interval: 6 };
const yearly: Recurrence = { unit: 'year', interval: 1 };

describe('advanceOnce', () => {
  it('respects the interval for every unit', () => {
    expect(advanceOnce('2026-12-17', daily)).toBe('2026-12-18');
    expect(advanceOnce('2026-12-17', weekly)).toBe('2026-12-24');
    expect(advanceOnce('2026-12-17', biweekly)).toBe('2026-12-31');
    expect(advanceOnce('2026-12-17', monthly)).toBe('2027-01-17');
    expect(advanceOnce('2026-12-17', quarterly)).toBe('2027-03-17');
    expect(advanceOnce('2026-12-17', halfYearly)).toBe('2027-06-17');
    expect(advanceOnce('2026-12-17', yearly)).toBe('2027-12-17');
  });

  it('clamps month ends and never advances zero days', () => {
    expect(advanceOnce('2026-01-31', monthly)).toBe('2026-02-28');
    expect(advanceOnce('2026-12-17', { unit: 'week', interval: 0 })).toBe('2026-12-24');
    expect(advanceOnce('2026-12-17', { unit: 'day', interval: -5 })).toBe('2026-12-18');
  });
});

describe('nextOccurrence', () => {
  it('keeps the rhythm when completed before the due date', () => {
    // Due Friday 18 Dec, completed Thursday 17 Dec → next is the following Friday.
    expect(nextOccurrence('2026-12-18', weekly, '2026-12-17')).toBe('2026-12-25');
    expect(nextOccurrence('2027-01-10', monthly, '2026-12-17')).toBe('2027-02-10');
  });

  it('always lands strictly after today', () => {
    // Completed on the due date itself → next cycle.
    expect(nextOccurrence('2026-12-17', weekly, '2026-12-17')).toBe('2026-12-24');
    // One day overdue → tomorrow would be the next cycle for a daily task.
    expect(nextOccurrence('2026-12-16', daily, '2026-12-17')).toBe('2026-12-18');
  });

  it('skips missed cycles instead of stacking them up', () => {
    // Weekly task due 10 days ago → next future Monday-ish date, not 3 days ago.
    expect(nextOccurrence('2026-12-07', weekly, '2026-12-17')).toBe('2026-12-21');
    // Daily task 3 days overdue → tomorrow.
    expect(nextOccurrence('2026-12-14', daily, '2026-12-17')).toBe('2026-12-18');
    // Weekly task overdue by exactly 14 days → the next cycle after today.
    expect(nextOccurrence('2026-12-03', weekly, '2026-12-17')).toBe('2026-12-24');
  });

  it('rolls monthly and yearly routines forward past long gaps', () => {
    expect(nextOccurrence('2026-10-01', monthly, '2026-12-17')).toBe('2027-01-01');
    expect(nextOccurrence('2024-01-15', yearly, '2026-12-17')).toBe('2027-01-15');
    expect(nextOccurrence('2026-01-31', monthly, '2026-03-01')).toBe('2026-03-28');
  });
});

describe('describeRecurrence', () => {
  it('uses singular wording for an interval of one', () => {
    expect(describeRecurrence(daily)).toBe('Every day');
    expect(describeRecurrence(weekly)).toBe('Every week');
    expect(describeRecurrence(monthly)).toBe('Every month');
    expect(describeRecurrence(yearly)).toBe('Every year');
  });

  it('uses plural wording for larger intervals', () => {
    expect(describeRecurrence(biweekly)).toBe('Every 2 weeks');
    expect(describeRecurrence(halfYearly)).toBe('Every 6 months');
    expect(describeRecurrence({ unit: 'day', interval: 3 })).toBe('Every 3 days');
    expect(describeRecurrence({ unit: 'year', interval: 2 })).toBe('Every 2 years');
  });
});
