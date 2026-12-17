import { pad2 } from './dates';

export const PRESET_DURATIONS = [15, 25, 50];
export const MIN_FOCUS_MINUTES = 5;
export const MAX_FOCUS_MINUTES = 180;

/** Parses a custom session length: whole minutes from 5 to 180, or null. */
export function parseCustomDuration(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const minutes = Number(trimmed);
  if (!Number.isInteger(minutes) || minutes < MIN_FOCUS_MINUTES || minutes > MAX_FOCUS_MINUTES) {
    return null;
  }
  return minutes;
}

/** Local 24h clock time when a session started at `nowMs` would end. */
export function formatEndTime(nowMs: number, durationMinutes: number): string {
  const end = new Date(nowMs + durationMinutes * 60_000);
  return `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
}
