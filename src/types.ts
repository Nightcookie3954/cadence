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
}

export type TabId = 'today' | 'focus' | 'deadlines' | 'recurring';

export interface BackupFile {
  app: 'cadence';
  exportedAt: string;
  data: AppData;
  photos: Record<string, string>;
}
