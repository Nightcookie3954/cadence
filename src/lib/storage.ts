import type {
  Achievement,
  AppData,
  Calendar,
  CalendarEvent,
  EventReminder,
  Item,
  Recurrence,
  StudySession,
  Subject,
  CompletionLog,
} from '../types';
import { isDateStr, isValidTime } from './dates';
import { defaultBlockedPackages, normalizeBlockedPackages } from './blocklist';
import { defaultCalendars, isValidIsoDateTime } from './calendarEvents';
import { MAX_REMINDER_OFFSET_MINUTES } from './reminders';

export const STORAGE_KEY = 'cadence:v1';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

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
    calendars: defaultCalendars(),
    events: [],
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

function normalizeCalendar(raw: unknown): Calendar | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const color =
    typeof r.color === 'string' && HEX_COLOR.test(r.color.trim())
      ? r.color.trim()
      : '#2f6b5e';
  const calendar: Calendar = {
    id: r.id,
    name: r.name.trim().slice(0, 60),
    color,
    visible: r.visible !== false,
  };
  if (typeof r.description === 'string' && r.description.trim()) {
    calendar.description = r.description.trim().slice(0, 300);
  }
  return calendar;
}

function normalizeEventReminder(raw: unknown): EventReminder | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  const minutes = r.minutesBefore;
  if (
    typeof minutes !== 'number' ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > MAX_REMINDER_OFFSET_MINUTES
  ) {
    return null;
  }
  return { id: r.id, minutesBefore: minutes };
}

function normalizeRecurrence(raw: unknown): Recurrence | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const unit = r.unit;
  if (unit !== 'day' && unit !== 'week' && unit !== 'month' && unit !== 'year') return null;
  const interval = Math.min(999, Math.max(1, Math.floor(Number(r.interval) || 1)));
  return { unit, interval };
}

function normalizeCalendarEvent(raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.title !== 'string' || !r.title.trim()) return null;
  if (!isValidIsoDateTime(r.start) || !isValidIsoDateTime(r.end)) return null;
  if (typeof r.calendarId !== 'string' || !r.calendarId.trim()) return null;

  const startMs = Date.parse(r.start);
  const endMs = Date.parse(r.end);
  const start = r.start;
  const end = endMs < startMs ? start : r.end;
  const now = new Date().toISOString();

  let color: string | null = null;
  if (typeof r.color === 'string' && HEX_COLOR.test(r.color.trim())) color = r.color.trim();

  const reminders: EventReminder[] = [];
  const seenReminderIds = new Set<string>();
  if (Array.isArray(r.reminders)) {
    for (const rawReminder of r.reminders) {
      const reminder = normalizeEventReminder(rawReminder);
      if (!reminder || seenReminderIds.has(reminder.id)) continue;
      seenReminderIds.add(reminder.id);
      reminders.push(reminder);
    }
  }

  const event: CalendarEvent = {
    id: r.id,
    title: r.title.trim().slice(0, 200),
    description: str(r.description),
    start,
    end,
    allDay: Boolean(r.allDay),
    calendarId: r.calendarId,
    color,
    recurrence: normalizeRecurrence(r.recurrence),
    reminders,
    createdAt: str(r.createdAt, now),
    updatedAt: str(r.updatedAt, now),
  };
  if (typeof r.location === 'string' && r.location.trim()) {
    event.location = r.location.trim().slice(0, 200);
  }
  return event;
}

/** Starter records from the old built-in sample set, dropped on load. */
function isSampleId(id: string): boolean {
  return id.startsWith('sample_');
}

function isSampleReminderKey(key: string): boolean {
  return key.split('|').some(isSampleId);
}

/** Coerces unknown input (stored data or an imported backup) into safe AppData. */
export function sanitizeData(raw: unknown): AppData {
  if (!raw || typeof raw !== 'object') return emptyData();
  const r = raw as Record<string, unknown>;
  const items = Array.isArray(r.items)
    ? r.items
        .map(normalizeItem)
        .filter((x): x is Item => x !== null && !isSampleId(x.id))
    : [];
  const subjects = Array.isArray(r.subjects)
    ? r.subjects
        .map(normalizeSubject)
        .filter((x): x is Subject => x !== null && !isSampleId(x.id))
    : [];
  const sessions = Array.isArray(r.sessions)
    ? r.sessions
        .map(normalizeSession)
        .filter((x): x is StudySession => x !== null && !isSampleId(x.id))
    : [];
  const completions = Array.isArray(r.completions)
    ? r.completions
        .map(normalizeCompletion)
        .filter(
          (x): x is CompletionLog =>
            x !== null && !isSampleId(x.id) && !isSampleId(x.itemId),
        )
    : [];
  const calendarsRaw = Array.isArray(r.calendars)
    ? r.calendars.map(normalizeCalendar).filter((x): x is Calendar => x !== null)
    : [];
  const seenCalendarIds = new Set<string>();
  const calendars = calendarsRaw.filter((c) => {
    if (seenCalendarIds.has(c.id)) return false;
    seenCalendarIds.add(c.id);
    return true;
  });
  const eventsRaw = Array.isArray(r.events)
    ? r.events
        .map(normalizeCalendarEvent)
        .filter((x): x is CalendarEvent => x !== null && !isSampleId(x.id))
    : [];
  const seenEventIds = new Set<string>();
  const events = eventsRaw.filter((e) => {
    if (seenEventIds.has(e.id)) return false;
    seenEventIds.add(e.id);
    return true;
  });
  const firedReminders: Record<string, number> = {};
  if (r.firedReminders && typeof r.firedReminders === 'object') {
    for (const [k, v] of Object.entries(r.firedReminders as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && !isSampleReminderKey(k)) {
        firedReminders[k] = v;
      }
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
    calendars,
    events,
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
