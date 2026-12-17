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

    case 'updateCalendar':
      return {
        ...state,
        calendars: calendarList(state).map((c) =>
          c.id === action.calendar.id ? action.calendar : c,
        ),
      };

    case 'deleteCalendar': {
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

    case 'addEvent':
      return {
        ...state,
        events: [...(state.events ?? []), action.event],
      };

    case 'updateEvent': {
      const previous = (state.events ?? []).find((e) => e.id === action.event.id);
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

    case 'deleteEvent':
      return {
        ...state,
        events: (state.events ?? []).filter((e) => e.id !== action.id),
        firedReminders: Object.fromEntries(
          Object.entries(state.firedReminders).filter(
            ([k]) => !k.startsWith(`event|${action.id}|`),
          ),
        ),
      };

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
