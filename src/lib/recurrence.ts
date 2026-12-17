import type { Recurrence } from '../types';
import { addDays, addMonths, addYears } from './dates';

export function advanceOnce(dateStr: string, rec: Recurrence): string {
  const n = Math.max(1, Math.floor(rec.interval || 1));
  switch (rec.unit) {
    case 'day':
      return addDays(dateStr, n);
    case 'week':
      return addDays(dateStr, n * 7);
    case 'month':
      return addMonths(dateStr, n);
    case 'year':
      return addYears(dateStr, n);
  }
}

/**
 * The next due date after completing a recurring item.
 * Advances from the scheduled due date (not the completion date) until the
 * result lands strictly after today, so an early completion keeps its rhythm
 * and a long-overdue item jumps straight to the next future occurrence.
 */
export function nextOccurrence(dueDate: string, rec: Recurrence, today: string): string {
  let cur = dueDate;
  for (let i = 0; i < 5000; i++) {
    cur = advanceOnce(cur, rec);
    if (cur > today) return cur;
  }
  return cur;
}

export function describeRecurrence(rec: Recurrence): string {
  const n = Math.max(1, Math.floor(rec.interval || 1));
  const unit = rec.unit;
  if (n === 1) {
    switch (unit) {
      case 'day':
        return 'Every day';
      case 'week':
        return 'Every week';
      case 'month':
        return 'Every month';
      case 'year':
        return 'Every year';
    }
  }
  return `Every ${n} ${unit}s`;
}
