import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import type { AppData, AppSettings, CompletionLog, Item, StudySession, Subject } from '../types';
import { loadData, saveData } from '../lib/storage';
import { newId } from '../lib/ids';
import { nextOccurrence } from '../lib/recurrence';
import { pruneFired } from '../lib/reminders';

export type AppAction =
  | { type: 'addItem'; item: Item }
  | { type: 'updateItem'; item: Item }
  | { type: 'deleteItem'; id: string }
  | { type: 'toggleItem'; id: string; now: string; today: string }
  | { type: 'addSubject'; subject: Subject }
  | { type: 'renameSubject'; id: string; name: string }
  | { type: 'deleteSubject'; id: string }
  | { type: 'logSession'; session: StudySession }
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

    case 'toggleItem': {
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

    case 'logSession':
      // Session ids come from the focus session, so a retried/duplicated native
      // completion can never log the same session twice.
      if (state.sessions.some((s) => s.id === action.session.id)) return state;
      return { ...state, sessions: [...state.sessions, action.session] };

    case 'deleteSession':
      return { ...state, sessions: state.sessions.filter((s) => s.id !== action.id) };

    case 'replaceAll':
      return action.data;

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
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, dispatch] = useReducer(reducer, undefined, loadData);
  const [storageOk, setStorageOk] = useState(true);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const ok = saveData(data);
    setStorageOk((prev) => (prev === ok ? prev : ok));
  }, [data]);

  return <AppContext.Provider value={{ data, dispatch, storageOk }}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
