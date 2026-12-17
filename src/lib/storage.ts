import type {
  Achievement,
  AppData,
  Item,
  Subject,
  StudySession,
  CompletionLog,
  Recurrence,
} from '../types';
import { isDateStr, isValidTime } from './dates';
import { defaultBlockedPackages, normalizeBlockedPackages } from './blocklist';

export const STORAGE_KEY = 'cadence:v1';

export function emptyData(): AppData {
  return {
    version: 1,
    items: [],
    subjects: [],
    sessions: [],
    completions: [],
    firedReminders: {},
    settings: { notificationsEnabled: true, blockedPackages: defaultBlockedPackages() },
    achievements: {},
  };
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function normalizeItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.title !== 'string') return null;
  if (!isDateStr(r.dueDate)) return null;
  const kind = r.kind === 'recurring' ? 'recurring' : 'deadline';
  const rec: Recurrence | null =
    r.recurrence && typeof r.recurrence === 'object'
      ? (() => {
          const rr = r.recurrence as Record<string, unknown>;
          const unit = rr.unit;
          if (unit !== 'day' && unit !== 'week' && unit !== 'month' && unit !== 'year') return null;
          const interval = Math.max(1, Math.floor(Number(rr.interval) || 1));
          return { unit, interval };
        })()
      : null;
  const offset =
    typeof r.reminderOffsetMinutes === 'number' && Number.isFinite(r.reminderOffsetMinutes)
      ? Math.max(0, Math.round(r.reminderOffsetMinutes))
      : null;
  const now = new Date().toISOString();
  return {
    id: r.id,
    kind,
    title: r.title.slice(0, 200),
    notes: str(r.notes),
    dueDate: r.dueDate,
    dueTime: isValidTime(r.dueTime) ? r.dueTime : null,
    recurrence: kind === 'recurring' ? (rec ?? { unit: 'week', interval: 1 }) : null,
    reminderOffsetMinutes: offset,
    reminderTime: isValidTime(r.reminderTime) ? r.reminderTime : null,
    hasPhoto: Boolean(r.hasPhoto),
    createdAt: str(r.createdAt, now),
    updatedAt: str(r.updatedAt, now),
    completedAt: kind === 'deadline' && typeof r.completedAt === 'string' ? r.completedAt : null,
  };
}

function normalizeSubject(raw: unknown): Subject | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null;
  return {
    id: r.id,
    name: r.name.slice(0, 60),
    color: str(r.color, '#2f6b5e'),
    createdAt: str(r.createdAt, new Date().toISOString()),
  };
}

function normalizeSession(raw: unknown): StudySession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.subjectId !== 'string') return null;
  const minutes = Math.round(Number(r.minutes));
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return {
    id: r.id,
    subjectId: r.subjectId,
    subjectName: str(r.subjectName, 'Study'),
    minutes,
    startedAt: str(r.startedAt, new Date().toISOString()),
    endedAt: str(r.endedAt, new Date().toISOString()),
  };
}

function normalizeCompletion(raw: unknown): CompletionLog | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.itemId !== 'string') return null;
  if (!isDateStr(r.dueDate)) return null;
  return {
    id: r.id,
    itemId: r.itemId,
    kind: r.kind === 'recurring' ? 'recurring' : 'deadline',
    title: str(r.title),
    dueDate: r.dueDate,
    completedAt: str(r.completedAt, new Date().toISOString()),
  };
}

/** Coerces unknown input (stored data or an imported backup) into safe AppData. */
export function sanitizeData(raw: unknown): AppData {
  if (!raw || typeof raw !== 'object') return emptyData();
  const r = raw as Record<string, unknown>;
  const items = Array.isArray(r.items) ? r.items.map(normalizeItem).filter((x): x is Item => x !== null) : [];
  const subjects = Array.isArray(r.subjects)
    ? r.subjects.map(normalizeSubject).filter((x): x is Subject => x !== null)
    : [];
  const sessions = Array.isArray(r.sessions)
    ? r.sessions.map(normalizeSession).filter((x): x is StudySession => x !== null)
    : [];
  const completions = Array.isArray(r.completions)
    ? r.completions.map(normalizeCompletion).filter((x): x is CompletionLog => x !== null)
    : [];
  const firedReminders: Record<string, number> = {};
  if (r.firedReminders && typeof r.firedReminders === 'object') {
    for (const [k, v] of Object.entries(r.firedReminders as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) firedReminders[k] = v;
    }
  }
  const settingsRaw = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>;
  const achievements: Record<string, Achievement> = {};
  if (r.achievements && typeof r.achievements === 'object' && !Array.isArray(r.achievements)) {
    for (const [id, raw] of Object.entries(r.achievements as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') continue;
      const a = raw as Record<string, unknown>;
      const progress = Math.max(0, Math.min(100, Math.round(Number(a.progress) || 0)));
      achievements[id] = {
        id,
        name: typeof a.name === 'string' ? a.name : id,
        description: typeof a.description === 'string' ? a.description : '',
        icon: typeof a.icon === 'string' ? a.icon : '🏆',
        unlockedAt: typeof a.unlockedAt === 'string' ? a.unlockedAt : null,
        progress,
      };
    }
  }
  return {
    version: 1,
    items,
    subjects,
    sessions,
    completions,
    firedReminders,
    settings: {
      notificationsEnabled: settingsRaw.notificationsEnabled !== false,
      blockedPackages: normalizeBlockedPackages(settingsRaw.blockedPackages),
    },
    achievements,
  };
}

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyData();
    return sanitizeData(JSON.parse(raw));
  } catch {
    return emptyData();
  }
}

/** Returns false when the browser refuses to persist (e.g. storage full or private mode). */
export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearStoredData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
