import { describe, expect, it } from 'vitest';
import type { AppData, CompletionLog, Item, StudySession } from '../types';
import { emptyData } from './storage';
import { reducer } from '../store/AppStore';
import {
  ACHIEVEMENT_IDS,
  computeStreaks,
  evaluateAchievements,
  newlyUnlocked,
} from './achievements';

function sessionAt(
  date: string,
  hour = 10,
  minutes = 25,
  subjectId = 'sub_1',
  id?: string,
): StudySession {
  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(y, m - 1, d, hour, 0, 0, 0);
  const end = new Date(start.getTime() + minutes * 60_000);
  return {
    id: id ?? `s_${date}_${hour}_${subjectId}_${Math.random().toString(36).slice(2, 7)}`,
    subjectId,
    subjectName: 'Maths',
    minutes,
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
  };
}

function withSessions(sessions: StudySession[]): AppData {
  return { ...emptyData(), sessions };
}

function nowOn(date: string, hour = 12): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
}

function completionOn(date: string, kind: CompletionLog['kind'] = 'deadline', hour = 18): CompletionLog {
  return {
    id: `done_${date}_${kind}_${Math.random().toString(36).slice(2, 7)}`,
    itemId: `item_${kind}`,
    kind,
    title: kind === 'deadline' ? 'Essay' : 'Water plants',
    dueDate: date,
    completedAt: nowOn(date, hour).toISOString(),
  };
}

function deadline(id: string, dueDate: string): Item {
  return {
    id,
    kind: 'deadline',
    title: 'Essay',
    notes: '',
    dueDate,
    dueTime: null,
    recurrence: null,
    reminderOffsetMinutes: null,
    reminderTime: null,
    hasPhoto: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    completedAt: null,
  };
}

describe('computeStreaks', () => {
  it('returns empty streaks with no sessions', () => {
    const streaks = computeStreaks(emptyData(), nowOn('2026-12-17'));
    expect(streaks).toMatchObject({
      dailyStreak: 0,
      dailyStreakBest: 0,
      weeklyStreak: 0,
      weeklyStreakBest: 0,
      lastFocusDate: null,
    });
  });

  it('counts consecutive days ending today and tracks the best run', () => {
    const data = withSessions([
      sessionAt('2026-12-10'),
      sessionAt('2026-12-11'),
      sessionAt('2026-12-12'),
      sessionAt('2026-12-15'),
      sessionAt('2026-12-16'),
      sessionAt('2026-12-17'),
    ]);
    const streaks = computeStreaks(data, nowOn('2026-12-17'));
    expect(streaks.dailyStreak).toBe(3);
    expect(streaks.dailyStreakStartDate).toBe('2026-12-15');
    expect(streaks.dailyStreakBest).toBe(3);
    expect(streaks.lastFocusDate).toBe('2026-12-17');
  });

  it('keeps the current daily streak alive until today ends, then resets it', () => {
    const data = withSessions([sessionAt('2026-12-15'), sessionAt('2026-12-16')]);
    expect(computeStreaks(data, nowOn('2026-12-17')).dailyStreak).toBe(2);
    expect(computeStreaks(data, nowOn('2026-12-18')).dailyStreak).toBe(0);
    expect(computeStreaks(data, nowOn('2026-12-18')).dailyStreakBest).toBe(2);
  });

  it('counts consecutive active weeks and keeps the best', () => {
    // Weeks of Mon 2026-11-30, Mon 2026-12-07, Mon 2026-12-14, gap, Mon 2026-12-28.
    const data = withSessions([
      sessionAt('2026-12-02'),
      sessionAt('2026-12-08'),
      sessionAt('2026-12-17'),
      sessionAt('2026-12-29'),
    ]);
    const current = computeStreaks(data, nowOn('2026-12-17'));
    expect(current.weeklyStreak).toBe(3);
    expect(current.weeklyStreakStartDate).toBe('2026-11-30');
    expect(current.weeklyStreakBest).toBe(3);

    const later = computeStreaks(data, nowOn('2026-12-29'));
    expect(later.weeklyStreak).toBe(1);
    expect(later.weeklyStreakBest).toBe(3);
  });

  it('counts completed deadlines and routines as active days', () => {
    const data: AppData = {
      ...emptyData(),
      sessions: [sessionAt('2026-12-15')],
      completions: [completionOn('2026-12-16', 'deadline'), completionOn('2026-12-17', 'recurring')],
    };
    const streaks = computeStreaks(data, nowOn('2026-12-17'));
    expect(streaks.dailyStreak).toBe(3);
    expect(streaks.dailyStreakStartDate).toBe('2026-12-15');
    expect(streaks.lastFocusDate).toBe('2026-12-17');
  });

  it('builds a streak from completions alone and keeps weekly streaks going', () => {
    const data: AppData = {
      ...emptyData(),
      completions: [completionOn('2026-12-08', 'recurring'), completionOn('2026-12-14')],
    };
    const streaks = computeStreaks(data, nowOn('2026-12-17'));
    expect(streaks.dailyStreak).toBe(0);
    expect(streaks.dailyStreakBest).toBe(1);
    expect(streaks.weeklyStreak).toBe(2);
  });

  it('ignores completions with an invalid timestamp', () => {
    const broken = { ...completionOn('2026-12-17'), completedAt: 'not a date' };
    const data: AppData = { ...emptyData(), completions: [broken] };
    expect(computeStreaks(data, nowOn('2026-12-17')).dailyStreak).toBe(0);
  });
});

describe('evaluateAchievements', () => {
  it('defines exactly 14 achievements and fills locked progress', () => {
    expect(ACHIEVEMENT_IDS).toHaveLength(14);
    const result = evaluateAchievements(withSessions([]), nowOn('2026-12-17'));
    expect(Object.keys(result)).toHaveLength(14);
    expect(result['first-focus'].unlockedAt).toBeNull();
    expect(result['first-focus'].progress).toBe(0);
  });

  it('unlocks first-focus and five-minutes, progress toward hour-master', () => {
    const data = withSessions([sessionAt('2026-12-17', 10, 25)]);
    const result = evaluateAchievements(data, nowOn('2026-12-17'));
    expect(result['first-focus'].unlockedAt).not.toBeNull();
    expect(result['five-minutes'].unlockedAt).not.toBeNull();
    expect(result['five-minutes'].progress).toBe(100);
    expect(result['hour-master'].unlockedAt).toBeNull();
    expect(result['hour-master'].progress).toBe(42);
  });

  it('preserves the original unlock timestamp on re-evaluation', () => {
    const data = withSessions([sessionAt('2026-12-17', 10, 25)]);
    const first = evaluateAchievements(data, '2026-12-10T10:00:00.000Z');
    const second = evaluateAchievements(
      { ...data, achievements: first },
      '2026-12-17T10:00:00.000Z',
    );
    expect(second['first-focus'].unlockedAt).toBe(first['first-focus'].unlockedAt);
    expect(newlyUnlocked(first, second)).toEqual([]);
  });

  it('unlocks hour, five-hour, week warrior and marathon milestones', () => {
    const sessions = [
      sessionAt('2026-12-15', 9, 50),
      sessionAt('2026-12-16', 9, 50),
      sessionAt('2026-12-17', 9, 50, 'sub_1', 's1'),
      sessionAt('2026-12-17', 11, 50, 'sub_1', 's2'),
      sessionAt('2026-12-17', 13, 50, 'sub_1', 's3'),
      sessionAt('2026-12-17', 15, 50, 'sub_1', 's4'),
    ]; // 300 minutes total = 5 hours in current week
    const result = evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'));
    expect(result['hour-master'].unlockedAt).not.toBeNull();
    expect(result['five-hour-hero'].unlockedAt).not.toBeNull();
    expect(result['week-warrior'].unlockedAt).toBeNull();
    expect(result['marathon'].unlockedAt).not.toBeNull();
    expect(result['perfectionist'].unlockedAt).toBeNull();
  });

  it('unlocks week warrior once a Monday-based week reaches 420 minutes', () => {
    const sessions = Array.from({ length: 9 }, (_, i) =>
      sessionAt('2026-12-17', 9 + i, 50, 'sub_1', `s${i}`),
    ); // 450 minutes in the week of Mon 2026-12-14
    const result = evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'));
    expect(result['week-warrior'].unlockedAt).not.toBeNull();
  });

  it('checks early bird and night owl using local start hour', () => {
    const early = withSessions([sessionAt('2026-12-17', 7, 25)]);
    const late = withSessions([sessionAt('2026-12-17', 20, 25)]);
    expect(evaluateAchievements(early, nowOn('2026-12-17'))['early-bird'].unlockedAt).not.toBeNull();
    expect(evaluateAchievements(early, nowOn('2026-12-17'))['night-owl'].unlockedAt).toBeNull();
    expect(evaluateAchievements(late, nowOn('2026-12-17'))['night-owl'].unlockedAt).not.toBeNull();
  });

  it('unlocks subject master after 50 hours on one subject', () => {
    const sessions = Array.from({ length: 75 }, (_, i) =>
      sessionAt('2026-12-17', 8, 40, 'sub_master', `m${i}`),
    ); // 3000 minutes
    const result = evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'));
    expect(result['subject-master'].unlockedAt).not.toBeNull();
  });

  it('unlocks daily warrior and focus ninja from streaks and session count', () => {
    const days = [
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
    ];
    const sessions = Array.from({ length: 25 }, (_, i) =>
      sessionAt(days[i % days.length], 9, 15, 'sub_1', `s${i}`),
    );
    const result = evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'));
    expect(result['daily-warrior'].unlockedAt).not.toBeNull();
    expect(result['focus-ninja'].unlockedAt).not.toBeNull();
  });

  it('unlocks comeback kid only for a 7-day run after a real break', () => {
    const fresh = [
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
    ].map((d) => sessionAt(d));
    expect(
      evaluateAchievements(withSessions(fresh), nowOn('2026-12-17'))['comeback-kid'].unlockedAt,
    ).toBeNull();

    const comeback = [
      '2026-12-01',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
    ].map((d) => sessionAt(d));
    expect(
      evaluateAchievements(withSessions(comeback), nowOn('2026-12-17'))['comeback-kid'].unlockedAt,
    ).not.toBeNull();
  });

  it('unlocks dedicated after three consecutive active months', () => {
    const sessions = [
      sessionAt('2026-10-05'),
      sessionAt('2026-11-05'),
      sessionAt('2026-12-05'),
    ];
    expect(
      evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'))['dedicated'].unlockedAt,
    ).not.toBeNull();

    const gap = [
      sessionAt('2026-09-05'),
      sessionAt('2026-10-05'),
      sessionAt('2026-12-05'),
    ];
    expect(
      evaluateAchievements(withSessions(gap), nowOn('2026-12-17'))['dedicated'].unlockedAt,
    ).toBeNull();
  });

  it('unlocks perfectionist for 10 sessions in one day', () => {
    const sessions = Array.from({ length: 10 }, (_, i) =>
      sessionAt('2026-12-17', 8, 5, 'sub_1', `p${i}`),
    );
    expect(
      evaluateAchievements(withSessions(sessions), nowOn('2026-12-17'))['perfectionist'].unlockedAt,
    ).not.toBeNull();
  });
});

describe('AppStore achievement integration', () => {
  it('unlocks achievements when a session is logged and ignores duplicates', () => {
    const state = emptyData();
    const session = sessionAt('2026-12-17', 10, 25);
    const next = reducer(state, {
      type: 'logSession',
      session,
      at: '2026-12-17T10:25:00.000Z',
    });
    expect(next.achievements['first-focus'].unlockedAt).toBe('2026-12-17T10:25:00.000Z');
    expect(nextlyUnlockedIds(state, next)).toEqual(['first-focus', 'five-minutes']);

    const duplicate = reducer(next, {
      type: 'logSession',
      session,
      at: '2026-12-18T10:25:00.000Z',
    });
    expect(duplicate).toBe(next);
  });

  it('re-evaluates achievements when a deadline is ticked off', () => {
    // Six focus days in a row, then finishing a deadline on day seven unlocks Daily Warrior.
    const sessions = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map(
      (d) => sessionAt(d),
    );
    const before = reducer(emptyData(), {
      type: 'replaceAll',
      data: { ...emptyData(), sessions, items: [deadline('item_1', '2026-12-17')] },
    });
    expect(before.achievements['daily-warrior'].unlockedAt).toBeNull();

    const ticked = reducer(before, {
      type: 'toggleItem',
      id: 'item_1',
      now: nowOn('2026-12-17', 18).toISOString(),
      today: '2026-12-17',
    });
    expect(ticked.achievements['daily-warrior'].unlockedAt).toBe(nowOn('2026-12-17', 18).toISOString());
    expect(nextlyUnlockedIds(before, ticked)).toEqual(['daily-warrior']);

    // Un-ticking keeps the badge (it was earned) but leaves state otherwise consistent.
    const unticked = reducer(ticked, {
      type: 'toggleItem',
      id: 'item_1',
      now: nowOn('2026-12-17', 19).toISOString(),
      today: '2026-12-17',
    });
    expect(unticked.completions).toHaveLength(0);
    expect(unticked.achievements['daily-warrior'].unlockedAt).toBe(
      ticked.achievements['daily-warrior'].unlockedAt,
    );
  });

  it('returns the same state when toggling an unknown item', () => {
    const state = emptyData();
    expect(
      reducer(state, { type: 'toggleItem', id: 'missing', now: '2026-12-17T10:00:00.000Z', today: '2026-12-17' }),
    ).toBe(state);
  });

  it('evaluates achievements after replaceAll', () => {
    const next = reducer(emptyData(), {
      type: 'replaceAll',
      data: withSessions([sessionAt('2026-12-17', 10, 25)]),
    });
    expect(next.achievements['first-focus'].unlockedAt).not.toBeNull();
  });
});

function nextlyUnlockedIds(before: AppData, after: AppData): string[] {
  return newlyUnlocked(before.achievements, after.achievements).map((a) => a.id);
}
