export type RecurrenceUnit = 'day' | 'week' | 'month' | 'year';

export interface Recurrence {
  unit: RecurrenceUnit;
  interval: number;
}

export type ItemKind = 'deadline' | 'recurring';

export interface Item {
  id: string;
  kind: ItemKind;
  title: string;
  notes: string;
  /** Local calendar date, YYYY-MM-DD. */
  dueDate: string;
  /** Local time, HH:mm, or null when the item is date-only (reminders default to 09:00). */
  dueTime: string | null;
  recurrence: Recurrence | null;
  /** Minutes before the due moment. 0 = at the due moment. null = no reminder. */
  reminderOffsetMinutes: number | null;
  /**
   * Time of day (HH:mm) for reminders on date-only items (when dueTime is null).
   * Chosen explicitly by the user; null only on older items, which fall back to 09:00.
   */
  reminderTime: string | null;
  hasPhoto: boolean;
  createdAt: string;
  updatedAt: string;
  /** Set only for completed one-off deadlines. Recurring items always stay open. */
  completedAt: string | null;
}

export interface CompletionLog {
  id: string;
  itemId: string;
  kind: ItemKind;
  title: string;
  /** The due date of the occurrence that was completed. */
  dueDate: string;
  completedAt: string;
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface StudySession {
  id: string;
  subjectId: string;
  subjectName: string;
  minutes: number;
  startedAt: string;
  endedAt: string;
}

export interface AppSettings {
  notificationsEnabled: boolean;
  /** Packages locked while a strict Focus session runs. Empty = block none. */
  blockedPackages: string[];
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** ISO timestamp when unlocked, or null while still locked. */
  unlockedAt: string | null;
  /** 0-100 progress toward unlocking. */
  progress: number;
}

export interface Streaks {
  dailyStreak: number;
  dailyStreakStartDate: string | null;
  dailyStreakBest: number;
  weeklyStreak: number;
  weeklyStreakStartDate: string | null;
  weeklyStreakBest: number;
  /** Last active day (focus session or completed deadline / routine), YYYY-MM-DD. */
  lastFocusDate: string | null;
}

export interface Calendar {
  id: string;
  name: string;
  /** Hex colour used for this calendar's events when an event has no custom colour. */
  color: string;
  visible: boolean;
  description?: string;
}

export interface EventReminder {
  id: string;
  /** Minutes before the event starts. 0 = at the start moment. */
  minutesBefore: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  /** ISO 8601 timestamp with timezone offset (or Z). */
  start: string;
  /** ISO 8601 timestamp with timezone offset (or Z). */
  end: string;
  allDay: boolean;
  calendarId: string;
  location?: string;
  /** Optional per-event colour override. Null/undefined uses the calendar colour. */
  color?: string | null;
  recurrence: Recurrence | null;
  reminders: EventReminder[];
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  version: 1;
  items: Item[];
  subjects: Subject[];
  sessions: StudySession[];
  completions: CompletionLog[];
  /** Maps a reminder key (item + due date + offset) to when it was last fired. */
  firedReminders: Record<string, number>;
  settings: AppSettings;
  achievements: Record<string, Achievement>;
  calendars?: Calendar[];
  events?: CalendarEvent[];
}

export type TabId = 'today' | 'focus' | 'schedule' | 'stats';

export interface BackupFile {
  app: 'cadence';
  exportedAt: string;
  data: AppData;
  photos: Record<string, string>;
}
