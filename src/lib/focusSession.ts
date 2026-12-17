/**
 * Strict focus sessions. A started session has no paused/finished state: it
 * simply runs from startedAt to endsAt. On Android the native layer owns the
 * authoritative copy; in the browser this localStorage copy is the fallback.
 */
export interface FocusSession {
  id: string;
  subjectId: string;
  subjectName: string;
  color: string;
  durationMinutes: number;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds. */
  endsAt: number;
}

export const WEB_FOCUS_KEY = 'cadence:timer:v2';
const LEGACY_TIMER_KEY = 'cadence:timer:v1';

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isFocusSession(value: unknown): value is FocusSession {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.subjectId === 'string' &&
    typeof v.subjectName === 'string' &&
    typeof v.color === 'string' &&
    isFiniteNumber(v.durationMinutes) &&
    v.durationMinutes > 0 &&
    isFiniteNumber(v.startedAt) &&
    isFiniteNumber(v.endsAt) &&
    v.endsAt > v.startedAt
  );
}

export function loadWebFocusSession(): FocusSession | null {
  try {
    // The pre-strict timer (with pause/skip state) is intentionally dropped.
    localStorage.removeItem(LEGACY_TIMER_KEY);
    const raw = localStorage.getItem(WEB_FOCUS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isFocusSession(parsed)) {
      localStorage.removeItem(WEB_FOCUS_KEY);
      return null;
    }
    return {
      ...parsed,
      durationMinutes: Math.max(1, Math.round(parsed.durationMinutes)),
      startedAt: Math.round(parsed.startedAt),
      endsAt: Math.round(parsed.endsAt),
    };
  } catch {
    return null;
  }
}

export function saveWebFocusSession(session: FocusSession): void {
  try {
    localStorage.setItem(WEB_FOCUS_KEY, JSON.stringify(session));
  } catch {
    /* persistence is best-effort in the browser build */
  }
}

export function clearWebFocusSession(): void {
  try {
    localStorage.removeItem(WEB_FOCUS_KEY);
  } catch {
    /* ignore */
  }
}
