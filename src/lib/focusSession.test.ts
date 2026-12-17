import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearWebFocusSession,
  isFocusSession,
  loadWebFocusSession,
  saveWebFocusSession,
  WEB_FOCUS_KEY,
  type FocusSession,
} from './focusSession';

const SESSION: FocusSession = {
  id: 'focus_1',
  subjectId: 'sub_1',
  subjectName: 'Maths',
  color: '#2f6b5e',
  durationMinutes: 25,
  startedAt: 1_000_000,
  endsAt: 1_000_000 + 25 * 60_000,
};

function installFakeStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  });
  return store;
}

describe('isFocusSession', () => {
  it('accepts a well-formed strict session', () => {
    expect(isFocusSession(SESSION)).toBe(true);
  });

  it('rejects malformed sessions (including the old paused timer shape)', () => {
    expect(isFocusSession(null)).toBe(false);
    expect(isFocusSession({ ...SESSION, id: 42 })).toBe(false);
    expect(isFocusSession({ ...SESSION, durationMinutes: 0 })).toBe(false);
    expect(isFocusSession({ ...SESSION, endsAt: SESSION.startedAt - 1 })).toBe(false);
    expect(isFocusSession({ subjectId: 'x', durationMin: 25, startedAt: 1, pausedAt: 2, pausedTotalMs: 0 })).toBe(false);
  });
});

describe('web focus session persistence', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = installFakeStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves, loads and clears the active session', () => {
    saveWebFocusSession(SESSION);
    expect(store.get(WEB_FOCUS_KEY)).toBe(JSON.stringify(SESSION));
    expect(loadWebFocusSession()).toEqual(SESSION);
    clearWebFocusSession();
    expect(loadWebFocusSession()).toBeNull();
  });

  it('drops the pre-strict timer key on load', () => {
    store.set('cadence:timer:v1', JSON.stringify({ subjectId: 'x', durationMin: 25, startedAt: 1, pausedAt: null }));
    saveWebFocusSession(SESSION);
    expect(loadWebFocusSession()).toEqual(SESSION);
    expect(store.has('cadence:timer:v1')).toBe(false);
  });

  it('discards corrupt stored data instead of crashing', () => {
    store.set(WEB_FOCUS_KEY, '{not json');
    expect(loadWebFocusSession()).toBeNull();
    store.set(WEB_FOCUS_KEY, JSON.stringify({ ...SESSION, endsAt: 0 }));
    expect(loadWebFocusSession()).toBeNull();
    expect(store.has(WEB_FOCUS_KEY)).toBe(false);
  });
});
