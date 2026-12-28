/**
 * Date helpers. Cadence stores all calendar dates as local `YYYY-MM-DD` strings
 * so that a deadline never shifts because of timezones or DST.
 */

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayStr(now: Date = new Date()): string {
  return toDateStr(now);
}

export function isDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isValidTime(s: unknown): s is string {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

/** Local Date at midday for a date string (midday keeps DST transitions harmless). */
export function parseDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function utcMs(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Whole days from `b` to `a` (a - b). */
export function diffDays(a: string, b: string): number {
  return Math.round((utcMs(a) - utcMs(b)) / 86_400_000);
}

export function addDays(dateStr: string, days: number): string {
  return fromUtcMs(utcMs(dateStr) + days * 86_400_000);
}

/** Adds months, clamping the day to the length of the target month (31 Jan + 1 → 28/29 Feb). */
export function addMonths(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(ny, nm + 1, 0).getDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${pad2(nm + 1)}-${pad2(nd)}`;
}

export function addYears(dateStr: string, years: number): string {
  // 29 Feb + 1 year clamps to 28 Feb via addMonths.
  return addMonths(dateStr, years * 12);
}

/** Monday-based start of week. */
export function startOfWeek(dateStr: string): string {
  const day = parseDateStr(dateStr).getDay(); // 0 Sun .. 6 Sat
  const offset = (day + 6) % 7;
  return addDays(dateStr, -offset);
}

/** Epoch milliseconds for the local date + time. Date-only items default to 09:00. */
export function dueTimestamp(dateStr: string, time: string | null): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (time ?? '09:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).getTime();
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdayLong(dateStr: string): string {
  return WEEKDAYS[parseDateStr(dateStr).getDay()];
}

export function weekdayShort(dateStr: string): string {
  return weekdayLong(dateStr).slice(0, 3);
}

/** e.g. "17 Dec" or "17 Dec 2027" when the year differs from `refYear`. */
export function formatShort(dateStr: string, refYear?: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const base = `${d} ${MONTHS_SHORT[m - 1]}`;
  const ref = refYear ?? new Date().getFullYear();
  return y === ref ? base : `${base} ${y}`;
}

/** e.g. "Thursday, 17 December". */
export function formatLong(dateStr: string): string {
  const dt = parseDateStr(dateStr);
  return dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** e.g. "Thu 17 Dec" (adds year when it differs from the reference year). */
export function formatWithWeekday(dateStr: string, refYear?: number): string {
  return `${weekdayShort(dateStr)} ${formatShort(dateStr, refYear)}`;
}

/** Today / Tomorrow / Yesterday / weekday within a week / short date otherwise. */
export function formatFriendly(dateStr: string, today: string = todayStr()): string {
  const delta = diffDays(dateStr, today);
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Tomorrow';
  if (delta === -1) return 'Yesterday';
  if (delta > 1 && delta < 7) return weekdayLong(dateStr);
  return formatWithWeekday(dateStr, Number(today.slice(0, 4)));
}

export function formatTime(time: string | null): string {
  return time ?? '';
}

/** "Overdue by 3 days" / "in 12 days" style relative label (date granularity). */
export function relativeDayLabel(dateStr: string, today: string = todayStr()): string {
  const delta = diffDays(dateStr, today);
  if (delta === 0) return 'today';
  if (delta === 1) return 'tomorrow';
  if (delta === -1) return 'yesterday';
  if (delta > 1) return `in ${delta} days`;
  return `${Math.abs(delta)} days ago`;
}

export function formatMinutes(total: number): string {
  const totalSeconds = Math.max(0, Math.round(total * 60));
  if (totalSeconds === 0) return '0 min';
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    const parts = [`${h} h`];
    if (m > 0) parts.push(`${m} min`);
    if (s > 0) parts.push(`${s} s`);
    return parts.join(' ');
  }
  return s > 0 ? `${m} min ${s} s` : `${m} min`;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${pad2(m)}:${pad2(rem)}`;
}

/** Short day label for chart bars, e.g. "M", "T", … */
export function weekdayInitial(dateStr: string): string {
  return weekdayLong(dateStr)[0];
}
