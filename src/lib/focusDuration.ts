import { pad2 } from './dates';
import { MAX_PLAN_ROUNDS } from './focusSession';

/** Preset focus lengths in minutes. */
export const PRESET_DURATIONS = [15, 25, 50];
export const MIN_FOCUS_SECONDS = 1;
export const MAX_FOCUS_MINUTES = 180;
export const MAX_FOCUS_SECONDS = MAX_FOCUS_MINUTES * 60;
export const MIN_BREAK_SECONDS = 1;
export const MAX_BREAK_MINUTES = 60;
export const MAX_BREAK_SECONDS = MAX_BREAK_MINUTES * 60;
export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = MAX_PLAN_ROUNDS;

/** Whole non-negative minutes/seconds part; blank counts as 0 while editing. */
function parsePart(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function parseDurationParts(minInput: string, secInput: string, maxSeconds: number): number | null {
  const minutes = parsePart(minInput);
  const seconds = parsePart(secInput);
  if (minutes === null || seconds === null || seconds > 59) return null;
  const total = minutes * 60 + seconds;
  if (total < 1 || total > maxSeconds) return null;
  return total;
}

/**
 * Parses a custom focus length from minutes + seconds: 1 second up to
 * 180:00. There is no 5-minute floor.
 */
export function parseCustomDuration(minInput: string, secInput: string): number | null {
  return parseDurationParts(minInput, secInput, MAX_FOCUS_SECONDS);
}

/** Parses a break length from minutes + seconds: 1 second up to 60:00. */
export function parseBreakDuration(minInput: string, secInput: string): number | null {
  return parseDurationParts(minInput, secInput, MAX_BREAK_SECONDS);
}

/** Parses a repeat count: whole numbers from 1 to 99, or null. */
export function parseRounds(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const rounds = Number(trimmed);
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) return null;
  return rounds;
}

/** Human duration: "45 s", "45 min", "1 min 30 s", "1 h 5 min", "1 h 5 min 10 s". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s === 0) return '0 s';
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    const parts = [`${h} h`];
    if (m > 0) parts.push(`${m} min`);
    if (rem > 0) parts.push(`${rem} s`);
    return parts.join(' ');
  }
  return rem > 0 ? `${m} min ${rem} s` : `${m} min`;
}

/** Local 24h clock time for an epoch-millisecond timestamp. */
export function formatTimeOfDay(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** End label for a plan: adds "tomorrow" or a date when it crosses midnight. */
export function formatEndLabel(nowMs: number, durationSeconds: number): string {
  const start = new Date(nowMs);
  const end = new Date(nowMs + durationSeconds * 1000);
  const time = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();
  if (sameDay) return `Ends at ${time}`;

  const tomorrow = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  const isTomorrow =
    tomorrow.getFullYear() === end.getFullYear() &&
    tomorrow.getMonth() === end.getMonth() &&
    tomorrow.getDate() === end.getDate();
  if (isTomorrow) return `Ends tomorrow at ${time}`;

  return `Ends ${end.getDate()} ${SHORT_MONTHS[end.getMonth()]} at ${time}`;
}
