import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import type {
  Achievement,
  AppData,
  AppSettings,
  Calendar,
  CalendarEvent,
  CompletionLog,
  Item,
  StudySession,
  Subject,
} from '../types';
import { loadData, saveData } from '../lib/storage';
import { evaluateAchievements, newlyUnlocked } from '../lib/achievements';
import { newId } from '../lib/ids';
import { nextOccurrence } from '../lib/recurrence';
import { pruneFired } from '../lib/reminders';
import { defaultCalendars } from '../lib/calendarEvents';
import type { DeviceCalendar, DeviceEvent } from '../lib/cadenceNative';
import {
  buildEventOverride,
  deletedDeviceCalendarIds,
  eventSeriesKey,
  materializeCalendars,
  mergeDeviceCalendarsAndEvents,
  materializeEvents,
  updateCalendarOverride,
} from '../lib/deviceCalendarSync';

export type AppAction =
  | { type: 'addItem'; item: Item }
  | { type: 'updateItem'; item: Item }
  | { type: 'deleteItem'; id: string }
  | { type: 'addCalendar'; calendar: Calendar }
  | { type: 'updateCalendar'; calendar: Calendar }
  | { type: 'deleteCalendar'; id: string }
  | { type: 'addEvent'; event: CalendarEvent }
  | { type: 'updateEvent'; event: CalendarEvent }
  | { type: 'deleteEvent'; id: string }
  | {
      type: 'syncDeviceCalendars';
      deviceCalendars: DeviceCalendar[];
      deviceEvents: DeviceEvent[];
      now: string;
    }
  | { type: 'saveEventOverride'; baseEventId: string; edited: CalendarEvent }
  | { type: 'resetEventOverride'; key: string }
  | { type: 'resetCalendarOverride'; id: string }
  | { type: 'restoreHiddenDeviceItems' }
  | { type: 'toggleItem'; id: string; now: string; today: string }
  | { type: 'addSubject'; subject: Subject }
  | { type: 'renameSubject'; id: string; name: string }
  | { type: 'deleteSubject'; id: string }
  | { type: 'logSession'; session: StudySession; at?: string }
  | { type: 'deleteSession'; id: string }
  | { type: 'replaceAll'; data: AppData }
  | { type: 'markRemindersFired'; keys: string[]; at: number }
  | { type: 'setSettings'; settings: Partial<AppSettings> };

function completionLog(item: Item, dueDate: string, completedAt: string): CompletionLog {
  return {
    id: newId('done'),
    itemId: item.id,
    kind: item.kind,
    title: item.title,
    dueDate,
    completedAt,
  };
}

type ToggleAction = Extract<AppAction, { type: 'toggleItem' }>;

function calendarList(state: AppData): Calendar[] {
  return state.calendars && state.calendars.length > 0 ? state.calendars : defaultCalendars();
}

function localCalendarsOf(state: AppData): Calendar[] {
  return calendarList(state).filter((c) => c.source !== 'device');
}

function localEventsOf(state: AppData): CalendarEvent[] {
  return (state.events ?? []).filter((e) => e.source !== 'device');
}

function materializeStateEvents(
  state: AppData,
  eventOverrides: AppData['eventOverrides'],
  eventTombstones: AppData['eventTombstones'],
  calendarOverrides: AppData['calendarOverrides'] = state.calendarOverrides ?? {},
  deviceEventBase: AppData['deviceEventBase'] = state.deviceEventBase ?? {},
): AppData {
  const deletedCalendars = deletedDeviceCalendarIds(calendarOverrides ?? {});
  return {
    ...state,
    events: materializeEvents(
      localEventsOf(state),
      deviceEventBase ?? {},
      eventOverrides ?? {},
      eventTombstones ?? [],
      deletedCalendars,
    ),
    eventOverrides,
    eventTombstones,
  };
}

/** Ticks a deadline on/off or rolls a routine forward. Returns `state` unchanged for unknown ids. */
function toggleItem(state: AppData, action: ToggleAction): AppData {
  const item = state.items.find((it) => it.id === action.id);
  if (!item) return state;

  if (item.kind === 'recurring') {
    const rec = item.recurrence ?? { unit: 'week' as const, interval: 1 };
    const next = nextOccurrence(item.dueDate, rec, action.today);
    return {
      ...state,
      items: state.items.map((it) =>
        it.id === item.id ? { ...it, dueDate: next, updatedAt: action.now } : it,
      ),
      completions: [...state.completions, completionLog(item, item.dueDate, action.now)],
    };
  }

  if (item.completedAt) {
    return {
      ...state,
      items: state.items.map((it) =>
        it.id === item.id ? { ...it, completedAt: null, updatedAt: action.now } : it,
      ),
      completions: state.completions.filter(
        (c) => !(c.itemId === item.id && c.dueDate === item.dueDate),
      ),
    };
  }

  return {
    ...state,
    items: state.items.map((it) =>
      it.id === item.id ? { ...it, completedAt: action.now, updatedAt: action.now } : it,
    ),
    completions: [...state.completions, completionLog(item, item.dueDate, action.now)],
  };
}

export function reducer(state: AppData, action: AppAction): AppData {
  switch (action.type) {
    case 'addItem':
      return { ...state, items: [...state.items, action.item] };

    case 'updateItem':
      return {
        ...state,
        items: state.items.map((it) => (it.id === action.item.id ? action.item : it)),
      };

    case 'deleteItem':
      return {
        ...state,
        items: state.items.filter((it) => it.id !== action.id),
        firedReminders: Object.fromEntries(
          Object.entries(state.firedReminders).filter(([k]) => !k.startsWith(`${action.id}|`)),
        ),
      };

    case 'addCalendar':
      return {
        ...state,
        calendars: [...calendarList(state), action.calendar],
      };

    case 'updateCalendar': {
      const existing = calendarList(state).find((c) => c.id === action.calendar.id);
      if (existing?.source === 'device') {
        const bases = { ...(state.deviceCalendarBase ?? {}) };
        const base = bases[existing.id] ?? existing;
        const overrides = { ...(state.calendarOverrides ?? {}) };
        const nextOverride = updateCalendarOverride(
          base,
          existing,
          overrides[existing.id],
          action.calendar,
        );
        if (nextOverride) overrides[existing.id] = nextOverride;
        else delete overrides[existing.id];
        bases[existing.id] = { ...base, visible: action.calendar.visible };
        return {
          ...state,
          calendars: materializeCalendars(localCalendarsOf(state), bases, overrides),
          deviceCalendarBase: bases,
          calendarOverrides: overrides,
        };
      }
      return {
        ...state,
        calendars: calendarList(state).map((c) =>
          c.id === action.calendar.id ? action.calendar : c,
        ),
      };
    }

    case 'resetCalendarOverride': {
      const target = calendarList(state).find((c) => c.id === action.id);
      if (target?.source !== 'device') return state;
      const overrides = { ...(state.calendarOverrides ?? {}) };
      delete overrides[action.id];
      const bases = { ...(state.deviceCalendarBase ?? {}) };
      const base = bases[action.id] ?? target;
      bases[action.id] = { ...base, visible: target.visible };
      return {
        ...state,
        calendars: materializeCalendars(localCalendarsOf(state), bases, overrides),
        deviceCalendarBase: bases,
        calendarOverrides: overrides,
      };
    }

    case 'deleteCalendar': {
      const target = calendarList(state).find((c) => c.id === action.id);
      if (target?.source === 'device') {
        const overrides = { ...(state.calendarOverrides ?? {}) };
        overrides[action.id] = { ...(overrides[action.id] ?? {}), deleted: true };
        const bases = state.deviceCalendarBase ?? {};
        return {
          ...state,
          calendars: materializeCalendars(localCalendarsOf(state), bases, overrides),
          events: materializeEvents(
            localEventsOf(state),
            state.deviceEventBase ?? {},
            state.eventOverrides ?? {},
            state.eventTombstones ?? [],
            deletedDeviceCalendarIds(overrides),
          ),
          calendarOverrides: overrides,
        };
      }
      const calendars = calendarList(state).filter((c) => c.id !== action.id);
      const removedEvents = new Set(
        (state.events ?? []).filter((e) => e.calendarId === action.id).map((e) => e.id),
      );
      const events = (state.events ?? []).filter((e) => e.calendarId !== action.id);
      if (removedEvents.size === 0) return { ...state, calendars, events };
      return {
        ...state,
        calendars,
        events,
        firedReminders: Object.fromEntries(
          Object.entries(state.firedReminders).filter(
            ([k]) => ![...removedEvents].some((id) => k.startsWith(`event|${id}|`)),
          ),
        ),
      };
    }

    case 'addEvent': {
      const calendar = calendarList(state).find((c) => c.id === action.event.calendarId);
      if (calendar?.source === 'device' || action.event.source === 'device') return state;
      return {
        ...state,
        events: [...(state.events ?? []), action.event],
      };
    }

    case 'updateEvent': {
      const previous = (state.events ?? []).find((e) => e.id === action.event.id);
      const previousCalendar = calendarList(state).find((c) => c.id === previous?.calendarId);
      const nextCalendar = calendarList(state).find((c) => c.id === action.event.calendarId);
      if (
        previous?.source === 'device' ||
        previousCalendar?.source === 'device' ||
        action.event.source === 'device' ||
        nextCalendar?.source === 'device'
      ) {
        return state;
      }
      const timingChanged =
        !previous ||
        previous.start !== action.event.start ||
        previous.end !== action.event.end ||
        previous.allDay !== action.event.allDay ||
        JSON.stringify(previous.recurrence) !== JSON.stringify(action.event.recurrence) ||
        JSON.stringify(previous.reminders) !== JSON.stringify(action.event.reminders);
      const firedReminders = timingChanged
        ? Object.fromEntries(
            Object.entries(state.firedReminders).filter(
              ([k]) => !k.startsWith(`event|${action.event.id}|`),
            ),
          )
        : state.firedReminders;
      return {
        ...state,
        events: (state.events ?? []).map((e) =>
          e.id === action.event.id ? action.event : e,
        ),
        firedReminders,
      };
    }

    case 'deleteEvent': {
      const existing = (state.events ?? []).find((e) => e.id === action.id);
      const existingCalendar = calendarList(state).find((c) => c.id === existing?.calendarId);
      if (existing?.source === 'device' || existingCalendar?.source === 'device') {
        if (!existing) return state;
        const key = eventSeriesKey(existing);
        const tombstones = Array.from(new Set([...(state.eventTombstones ?? []), key]));
        return materializeStateEvents(state, state.eventOverrides, tombstones);
      }
      return {
        ...state,
        events: (state.events ?? []).filter((e) => e.id !== action.id),
        firedReminders: Object.fromEntries(
          Object.entries(state.firedReminders).filter(
            ([k]) => !k.startsWith(`event|${action.id}|`),
          ),
        ),
      };
    }

    case 'saveEventOverride': {
      const bases = state.deviceEventBase ?? {};
      const key = eventSeriesKey(action.edited);
      const base =
        bases[action.baseEventId] ??
        Object.values(bases).find((candidate) => eventSeriesKey(candidate) === key);
      if (!base) return state;
      const override = buildEventOverride(base, action.edited);
      const overrides = { ...(state.eventOverrides ?? {}) };
      if (override) overrides[key] = override;
      else delete overrides[key];
      const tombstones = (state.eventTombstones ?? []).filter((item) => item !== key);
      return materializeStateEvents(state, overrides, tombstones);
    }

    case 'resetEventOverride': {
      const overrides = { ...(state.eventOverrides ?? {}) };
      if (!(action.key in overrides)) return state;
      delete overrides[action.key];
      return materializeStateEvents(state, overrides, state.eventTombstones);
    }

    case 'restoreHiddenDeviceItems': {
      const overrides: Record<string, NonNullable<AppData['calendarOverrides']>[string]> = {};
      for (const [id, override] of Object.entries(state.calendarOverrides ?? {})) {
        const { deleted: _deleted, ...rest } = override;
        if (Object.keys(rest).length > 0) overrides[id] = rest;
      }
      const bases = state.deviceCalendarBase ?? {};
      const deleted = deletedDeviceCalendarIds(overrides);
      return {
        ...state,
        calendars: materializeCalendars(localCalendarsOf(state), bases, overrides),
        events: materializeEvents(
          localEventsOf(state),
          state.deviceEventBase ?? {},
          state.eventOverrides ?? {},
          [],
          deleted,
        ),
        calendarOverrides: overrides,
        eventTombstones: [],
      };
    }

    case 'syncDeviceCalendars': {
      const merged = mergeDeviceCalendarsAndEvents(
        state,
        action.deviceCalendars,
        action.deviceEvents,
        action.now,
      );
      return { ...state, ...merged };
    }

    case 'toggleItem': {
      // Completions count toward streaks, so ticking (or un-ticking) can unlock badges.
      const next = toggleItem(state, action);
      if (next === state) return state;
      return { ...next, achievements: evaluateAchievements(next, action.now) };
    }

    case 'addSubject':
      return { ...state, subjects: [...state.subjects, action.subject] };

    case 'renameSubject':
      return {
        ...state,
        subjects: state.subjects.map((s) =>
          s.id === action.id ? { ...s, name: action.name } : s,
        ),
      };

    case 'deleteSubject':
      return {
        ...state,
        subjects: state.subjects.filter((s) => s.id !== action.id),
      };

    case 'logSession': {
      // Session ids come from the focus session, so a retried/duplicated native
      // completion can never log the same session twice.
      if (state.sessions.some((s) => s.id === action.session.id)) return state;
      const next = { ...state, sessions: [...state.sessions, action.session] };
      return {
        ...next,
        achievements: evaluateAchievements(next, action.at ?? new Date()),
      };
    }

    case 'deleteSession': {
      const next = { ...state, sessions: state.sessions.filter((s) => s.id !== action.id) };
      return { ...next, achievements: evaluateAchievements(next) };
    }

    case 'replaceAll': {
      const now = new Date();
      return { ...action.data, achievements: evaluateAchievements(action.data, now) };
    }

    case 'markRemindersFired': {
      const firedReminders = { ...state.firedReminders };
      for (const k of action.keys) firedReminders[k] = action.at;
      return { ...state, firedReminders: pruneFired(firedReminders, action.at) };
    }

    case 'setSettings':
      return { ...state, settings: { ...state.settings, ...action.settings } };
  }
}

interface AppContextValue {
  data: AppData;
  dispatch: Dispatch<AppAction>;
  storageOk: boolean;
  achievementToasts: Achievement[];
  dismissAchievementToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, dispatch] = useReducer(reducer, undefined, () => {
    const loaded = loadData();
    // Older installs have no calendars yet: seed the starter set on first load.
    const calendars = loaded.calendars && loaded.calendars.length > 0 ? loaded.calendars : defaultCalendars();
    const withCalendars = { ...loaded, calendars, events: loaded.events ?? [] };
    // Fill in achievements earned before this version existed.
    return { ...withCalendars, achievements: evaluateAchievements(withCalendars) };
  });
  const [storageOk, setStorageOk] = useState(true);
  const [achievementToasts, setAchievementToasts] = useState<Achievement[]>([]);
  const first = useRef(true);
  const prevAchievements = useRef(data.achievements);
  const suppressToasts = useRef(false);

  const wrappedDispatch = useCallback<Dispatch<AppAction>>((action) => {
    if (action.type === 'replaceAll') suppressToasts.current = true;
    dispatch(action);
  }, []);

  const dismissAchievementToast = useCallback((id: string) => {
    setAchievementToasts((queue) => queue.filter((a) => a.id !== id));
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const ok = saveData(data);
    setStorageOk((prev) => (prev === ok ? prev : ok));
  }, [data]);

  useEffect(() => {
    const prev = prevAchievements.current;
    prevAchievements.current = data.achievements;
    if (suppressToasts.current) {
      suppressToasts.current = false;
      return;
    }
    const unlocked = newlyUnlocked(prev, data.achievements);
    if (unlocked.length > 0) {
      setAchievementToasts((queue) => [...queue, ...unlocked]);
    }
  }, [data.achievements]);

  return (
    <AppContext.Provider
      value={{ data, dispatch: wrappedDispatch, storageOk, achievementToasts, dismissAchievementToast }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
