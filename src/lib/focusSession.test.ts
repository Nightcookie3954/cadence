import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFocusSession,
  clearWebFocusSession,
  completedFocusBlocks,
  focusPhaseAt,
  isFocusSession,
  loadWebFocusSession,
  nextFocusTransitionAt,
  planEndsAt,
  planTotalSeconds,
  saveWebFocusSession,
  WEB_FOCUS_KEY,
  type FocusSession,
} from './focusSession';

const MIN = 60_000;
const SEC = 1000;
const START = 1_000_000_000;

const SESSION: FocusSession = {
  id: 'focus_1',
  subjectId: 'sub_1',
  subjectName: 'Maths',
  color: '#2f6b5e',
  durationSeconds: 25 * 60,
  breakSeconds: 0,
  rounds: 1,
  alarmEnabled: true,
  startedAt: START,
  endsAt: START + 25 * MIN,
};

const PLAN: FocusSession = {
  id: 'plan_1',
  subjectId: 'sub_1',
  subjectName: 'Maths',
  color: '#2f6b5e',
  durationSeconds: 45 * 60,
  breakSeconds: 5 * 60,
  rounds: 3,
  alarmEnabled: true,
  startedAt: START,
  endsAt: START + 145 * MIN,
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
    expect(isFocusSession(PLAN)).toBe(true);
  });

  it('accepts legacy sessions without interval or alarm fields', () => {
    const { breakSeconds: _b, rounds: _r, alarmEnabled: _a, ...legacy } = SESSION;
    expect(isFocusSession(legacy)).toBe(true);
    const oldMinutes = {
      id: 'old',
      subjectId: 'sub_1',
      subjectName: 'Maths',
      color: '#2f6b5e',
      durationMinutes: 25,
      startedAt: START,
      endsAt: START + 25 * MIN,
    };
    expect(isFocusSession(oldMinutes)).toBe(true);
  });

  it('rejects malformed sessions (including the old paused timer shape)', () => {
    expect(isFocusSession(null)).toBe(false);
    expect(isFocusSession({ ...SESSION, id: 42 })).toBe(false);
    expect(isFocusSession({ ...SESSION, durationSeconds: 0 })).toBe(false);
    expect(isFocusSession({ ...SESSION, endsAt: SESSION.startedAt - 1 })).toBe(false);
    expect(isFocusSession({ ...PLAN, rounds: 0 })).toBe(false);
    expect(isFocusSession({ ...PLAN, rounds: 100 })).toBe(false);
    expect(isFocusSession({ ...PLAN, rounds: 1.5 })).toBe(false);
    expect(isFocusSession({ ...PLAN, breakSeconds: -1 })).toBe(false);
    expect(isFocusSession({ ...PLAN, alarmEnabled: 'yes' })).toBe(false);
    expect(isFocusSession({ subjectId: 'x', durationMin: 25, startedAt: 1, pausedAt: 2, pausedTotalMs: 0 })).toBe(false);
  });
});

describe('interval plan timing', () => {
  it('computes the end after the last focus block (no trailing break)', () => {
    expect(planEndsAt(START, 45 * 60, 5 * 60, 3)).toBe(START + 145 * MIN);
    expect(planTotalSeconds(45 * 60, 5 * 60, 3)).toBe(145 * 60);
    // A single round never adds a break after it.
    expect(planEndsAt(START, 45 * 60, 5 * 60, 1)).toBe(START + 45 * MIN);
    expect(planTotalSeconds(45 * 60, 5 * 60, 1)).toBe(45 * 60);
  });

  it('builds a normalized plan snapshot', () => {
    const plan = buildFocusSession({
      id: 'plan_x',
      subjectId: 'sub_1',
      subjectName: 'Maths',
      color: '#2f6b5e',
      focusSeconds: 45 * 60,
      breakSeconds: 5 * 60,
      rounds: 3,
      alarmEnabled: false,
      startedAt: START,
    });
    expect(plan.endsAt).toBe(START + 145 * MIN);
    expect(plan.rounds).toBe(3);
    expect(plan.breakSeconds).toBe(5 * 60);
    expect(plan.alarmEnabled).toBe(false);
  });

  it('supports second-level plans down to 1 second', () => {
    const plan = buildFocusSession({
      id: 'short',
      subjectId: 'sub_1',
      subjectName: 'Maths',
      color: '#2f6b5e',
      focusSeconds: 10,
      breakSeconds: 5,
      rounds: 2,
      alarmEnabled: true,
      startedAt: START,
    });
    expect(plan.endsAt).toBe(START + 25 * SEC);
    expect(focusPhaseAt(plan, START + 9 * SEC)).toMatchObject({ phase: 'focus', round: 1, phaseEndsAt: START + 10 * SEC });
    expect(focusPhaseAt(plan, START + 10 * SEC)).toMatchObject({
      phase: 'break',
      round: 1,
      phaseStartedAt: START + 10 * SEC,
      phaseEndsAt: START + 15 * SEC,
    });
    expect(focusPhaseAt(plan, START + 15 * SEC)).toMatchObject({
      phase: 'focus',
      round: 2,
      phaseEndsAt: START + 25 * SEC,
    });
    expect(focusPhaseAt(plan, START + 25 * SEC)).toBeNull();
    expect(completedFocusBlocks(plan, START + 25 * SEC).map((b) => [b.id, b.startedAt, b.endsAt])).toEqual([
      ['short:1', START, START + 10 * SEC],
      ['short:2', START + 15 * SEC, START + 25 * SEC],
    ]);
  });

  it('walks focus and break phases for every round', () => {
    expect(focusPhaseAt(PLAN, START)).toMatchObject({ phase: 'focus', round: 1 });
    expect(focusPhaseAt(PLAN, START + 44 * MIN)).toMatchObject({
      phase: 'focus',
      round: 1,
      phaseEndsAt: START + 45 * MIN,
    });
    expect(focusPhaseAt(PLAN, START + 45 * MIN)).toMatchObject({
      phase: 'break',
      round: 1,
      phaseStartedAt: START + 45 * MIN,
      phaseEndsAt: START + 50 * MIN,
    });
    expect(focusPhaseAt(PLAN, START + 50 * MIN)).toMatchObject({
      phase: 'focus',
      round: 2,
      phaseEndsAt: START + 95 * MIN,
    });
    expect(focusPhaseAt(PLAN, START + 95 * MIN)).toMatchObject({
      phase: 'break',
      round: 2,
      phaseEndsAt: START + 100 * MIN,
    });
    expect(focusPhaseAt(PLAN, START + 100 * MIN)).toMatchObject({
      phase: 'focus',
      round: 3,
      phaseEndsAt: START + 145 * MIN,
    });
    expect(focusPhaseAt(PLAN, START + 145 * MIN)).toBeNull();
  });

  it('treats a single session with configured break seconds as one focus block', () => {
    const single = { ...SESSION, breakSeconds: 5 * 60, endsAt: START + 25 * MIN };
    expect(focusPhaseAt(single, START + 24 * MIN)?.phase).toBe('focus');
    expect(focusPhaseAt(single, START + 25 * MIN)).toBeNull();
  });

  it('reports the next phase transition, or null at the end', () => {
    expect(nextFocusTransitionAt(PLAN, START)).toBe(START + 45 * MIN);
    expect(nextFocusTransitionAt(PLAN, START + 46 * MIN)).toBe(START + 50 * MIN);
    expect(nextFocusTransitionAt(PLAN, START + 96 * MIN)).toBe(START + 100 * MIN);
    expect(nextFocusTransitionAt(PLAN, START + 101 * MIN)).toBe(START + 145 * MIN);
    expect(nextFocusTransitionAt(PLAN, START + 145 * MIN)).toBeNull();
  });
});

describe('completedFocusBlocks', () => {
  it('returns only finished focus blocks, oldest first, with per-round ids', () => {
    expect(completedFocusBlocks(PLAN, START + 44 * MIN)).toEqual([]);

    const first = completedFocusBlocks(PLAN, START + 49 * MIN);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      id: 'plan_1:1',
      durationSeconds: 45 * 60,
      breakSeconds: 0,
      rounds: 1,
      startedAt: START,
      endsAt: START + 45 * MIN,
    });

    const two = completedFocusBlocks(PLAN, START + 95 * MIN);
    expect(two.map((b) => b.id)).toEqual(['plan_1:1', 'plan_1:2']);
    expect(two[1].startedAt).toBe(START + 50 * MIN);
    expect(two[1].endsAt).toBe(START + 95 * MIN);

    const all = completedFocusBlocks(PLAN, START + 145 * MIN);
    expect(all.map((b) => b.id)).toEqual(['plan_1:1', 'plan_1:2', 'plan_1:3']);
    expect(all[2].startedAt).toBe(START + 100 * MIN);
    expect(all[2].endsAt).toBe(START + 145 * MIN);
  });

  it('keeps the plan id for a single-session block', () => {
    const blocks = completedFocusBlocks(SESSION, START + 25 * MIN);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].id).toBe('focus_1');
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

  it('loads an interval plan unchanged', () => {
    saveWebFocusSession(PLAN);
    expect(loadWebFocusSession()).toEqual(PLAN);
  });

  it('fills defaults and converts minutes for legacy stored sessions', () => {
    store.set(
      WEB_FOCUS_KEY,
      JSON.stringify({
        id: 'old',
        subjectId: 'sub_1',
        subjectName: 'Maths',
        color: '#2f6b5e',
        durationMinutes: 25,
        breakMinutes: 5,
        rounds: 2,
        startedAt: START,
        endsAt: START + 55 * MIN,
      }),
    );
    expect(loadWebFocusSession()).toMatchObject({
      durationSeconds: 25 * 60,
      breakSeconds: 5 * 60,
      rounds: 2,
      alarmEnabled: true,
    });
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
