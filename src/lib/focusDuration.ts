import { pad2 } from './dates';
import { MAX_PLAN_ROUNDS } from './focusSession';

export const PRESET_DURATIONS = [15, 25, 50];
export const MIN_FOCUS_MINUTES = 5;
export const MAX_FOCUS_MINUTES = 180;
export const MIN_BREAK_MINUTES = 1;
export const MAX_BREAK_MINUTES = 60;
export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = MAX_PLAN_ROUNDS;

function parseWholeMinutes(input: string, min: number, max: number): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const minutes = Number(trimmed);
  if (!Number.isInteger(minutes) || minutes < min || minutes > max) {
    return null;
  }
  return minutes;
}

/** Parses a custom session length: whole minutes from 5 to 180, or null. */
export function parseCustomDuration(input: string): number | null {
  return parseWholeMinutes(input, MIN_FOCUS_MINUTES, MAX_FOCUS_MINUTES);
}

/** Parses a break length: whole minutes from 1 to 60, or null. */
export function parseBreakDuration(input: string): number | null {
  return parseWholeMinutes(input, MIN_BREAK_MINUTES, MAX_BREAK_MINUTES);
}

/** Parses a repeat count: whole numbers from 1 to 99, or null. */
export function parseRounds(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const rounds = Number(trimmed);
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) return null;
  return rounds;
}

/** Local 24h clock time when a session started at `nowMs` would end. */
export function formatEndTime(nowMs: number, durationMinutes: number): string {
  const end = new Date(nowMs + durationMinutes * 60_000);
  return `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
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
export function formatEndLabel(nowMs: number, durationMinutes: number): string {
  const start = new Date(nowMs);
  const end = new Date(nowMs + durationMinutes * 60_000);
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
