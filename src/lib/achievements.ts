import type { Achievement, AppData, CompletionLog, Streaks, StudySession } from '../types';
import { addDays, diffDays, startOfWeek, toDateStr, todayStr } from './dates';

/**
 * Streaks are derived from logged focus sessions and completed deadlines /
 * routines, so they survive reloads and backups and never drift.
 */
export const EMPTY_STREAKS: Streaks = {
  dailyStreak: 0,
  dailyStreakStartDate: null,
  dailyStreakBest: 0,
  weeklyStreak: 0,
  weeklyStreakStartDate: null,
  weeklyStreakBest: 0,
  lastFocusDate: null,
};

/** Local calendar date (YYYY-MM-DD) a session started on. */
export function sessionDay(session: StudySession): string {
  return toDateStr(new Date(session.startedAt));
}

function validSessions(data: AppData): StudySession[] {
  return data.sessions.filter((s) => Number.isFinite(new Date(s.startedAt).getTime()));
}

function totalMinutes(data: AppData): number {
  return validSessions(data).reduce((sum, s) => sum + s.minutes, 0);
}

/** Minutes logged in the current Monday-based calendar week. */
export function weekMinutes(data: AppData, now: Date = new Date()): number {
  const today = todayStr(now);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  return validSessions(data).reduce((sum, s) => {
    const day = sessionDay(s);
    return day >= weekStart && day <= weekEnd ? sum + s.minutes : sum;
  }, 0);
}

function maxSubjectMinutes(data: AppData): number {
  const bySubject = new Map<string, number>();
  for (const s of validSessions(data)) {
    bySubject.set(s.subjectId, (bySubject.get(s.subjectId) ?? 0) + s.minutes);
  }
  return Math.max(0, ...bySubject.values());
}

function maxSessionsInOneDay(data: AppData): number {
  const byDay = new Map<string, number>();
  for (const s of validSessions(data)) {
    const day = sessionDay(s);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  return Math.max(0, ...byDay.values());
}

/** Local calendar date (YYYY-MM-DD) a deadline or routine was ticked off, or null if invalid. */
export function completionDay(completion: CompletionLog): string | null {
  const at = new Date(completion.completedAt);
  return Number.isFinite(at.getTime()) ? toDateStr(at) : null;
}

/**
 * Days that count toward streaks: any day with a logged focus session or a
 * completed deadline / ticked-off routine. Un-ticking a deadline removes its
 * completion log, so that day stops counting again.
 */
function activeDateSet(data: AppData): Set<string> {
  const days = new Set(validSessions(data).map(sessionDay));
  for (const c of data.completions) {
    const day = completionDay(c);
    if (day) days.add(day);
  }
  return days;
}

function consecutiveRuns(sorted: string[]): string[][] {
  const runs: string[][] = [];
  let current: string[] = [];
  for (const day of sorted) {
    const prev = current[current.length - 1];
    if (!prev || diffDays(day, prev) === 1) {
      current.push(day);
    } else {
      runs.push(current);
      current = [day];
    }
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

/** True when a 7+ day run started after at least one earlier session (a real break). */
function hasComebackStreak(data: AppData): boolean {
  const days = [...activeDateSet(data)].sort();
  const runs = consecutiveRuns(days);
  return runs.some((run, i) => i > 0 && run.length >= 7);
}

/** Longest run of consecutive calendar months containing at least one session. */
function maxConsecutiveActiveMonths(data: AppData): number {
  const months = [
    ...new Set(
      [...activeDateSet(data)].map((day) => {
        const [y, m] = day.split('-').map(Number);
        return y * 12 + (m - 1);
      }),
    ),
  ].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const month of months) {
    run = prev !== null && month === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = month;
  }
  return best;
}

export function computeStreaks(data: AppData, now: Date = new Date()): Streaks {
  const days = [...activeDateSet(data)].sort();
  if (days.length === 0) return { ...EMPTY_STREAKS };

  const today = todayStr(now);
  const yesterday = addDays(today, -1);

  // Daily current streak stays alive through today even before the first session.
  let endDay: string | null = null;
  if (days.includes(today)) endDay = today;
  else if (days.includes(yesterday)) endDay = yesterday;
  let dailyStreak = 0;
  if (endDay) {
    const daySet = new Set(days);
    let cursor = endDay;
    while (daySet.has(cursor)) {
      dailyStreak += 1;
      cursor = addDays(cursor, -1);
    }
  }
  const dailyStreakBest = Math.max(...consecutiveRuns(days).map((run) => run.length));

  const weeks = [...new Set(days.map((day) => startOfWeek(day)))].sort();
  const weekSet = new Set(weeks);
  const thisWeek = startOfWeek(today);
  const lastWeek = addDays(thisWeek, -7);
  let endWeek: string | null = null;
  if (weekSet.has(thisWeek)) endWeek = thisWeek;
  else if (weekSet.has(lastWeek)) endWeek = lastWeek;
  let weeklyStreak = 0;
  if (endWeek) {
    let cursor = endWeek;
    while (weekSet.has(cursor)) {
      weeklyStreak += 1;
      cursor = addDays(cursor, -7);
    }
  }
  let weeklyStreakBest = 0;
  let run = 0;
  let prevWeek: string | null = null;
  for (const week of weeks) {
    run = prevWeek !== null && diffDays(week, prevWeek) === 7 ? run + 1 : 1;
    weeklyStreakBest = Math.max(weeklyStreakBest, run);
    prevWeek = week;
  }

  return {
    dailyStreak,
    dailyStreakStartDate: endDay ? addDays(endDay, -(dailyStreak - 1)) : null,
    dailyStreakBest,
    weeklyStreak,
    weeklyStreakStartDate: endWeek ? addDays(endWeek, -(weeklyStreak - 1) * 7) : null,
    weeklyStreakBest,
    lastFocusDate: days[days.length - 1],
  };
}

interface AchievementMetric {
  id: string;
  name: string;
  description: string;
  icon: string;
  target: number;
  value: (data: AppData, streaks: Streaks, now: Date) => number;
}

const METRICS: AchievementMetric[] = [
  {
    id: 'first-focus',
    name: 'First Focus',
    description: 'Complete your first focus session',
    icon: '🚀',
    target: 1,
    value: (d) => validSessions(d).length,
  },
  {
    id: 'five-minutes',
    name: 'Five Minutes',
    description: 'Focus for 5 minutes in total',
    icon: '⏱️',
    target: 5,
    value: (d) => totalMinutes(d),
  },
  {
    id: 'hour-master',
    name: 'Hour Master',
    description: 'Focus for 60 minutes in total',
    icon: '⏰',
    target: 60,
    value: (d) => totalMinutes(d),
  },
  {
    id: 'five-hour-hero',
    name: 'Five Hour Hero',
    description: 'Focus for 5 hours in total',
    icon: '🦸',
    target: 300,
    value: (d) => totalMinutes(d),
  },
  {
    id: 'week-warrior',
    name: 'Week Warrior',
    description: 'Focus for 7 hours in one week',
    icon: '⚔️',
    target: 420,
    value: (d, _streaks, now) => weekMinutes(d, now),
  },
  {
    id: 'early-bird',
    name: 'Early Bird',
    description: 'Start a session before 8am',
    icon: '🌅',
    target: 1,
    value: (d) =>
      validSessions(d).filter((s) => new Date(s.startedAt).getHours() < 8).length,
  },
  {
    id: 'night-owl',
    name: 'Night Owl',
    description: 'Start a session after 8pm',
    icon: '🦉',
    target: 1,
    value: (d) =>
      validSessions(d).filter((s) => new Date(s.startedAt).getHours() >= 20).length,
  },
  {
    id: 'subject-master',
    name: 'Subject Master',
    description: 'Focus for 50 hours on one subject',
    icon: '📚',
    target: 3000,
    value: (d) => maxSubjectMinutes(d),
  },
  {
    id: 'daily-warrior',
    name: 'Daily Warrior',
    description: 'Stay active 7 days in a row',
    icon: '🔥',
    target: 7,
    value: (_d, streaks) => streaks.dailyStreakBest,
  },
  {
    id: 'focus-ninja',
    name: 'Focus Ninja',
    description: 'Complete 25 focus sessions',
    icon: '🥷',
    target: 25,
    value: (d) => validSessions(d).length,
  },
  {
    id: 'comeback-kid',
    name: 'Comeback Kid',
    description: 'Build a 7-day streak after a break',
    icon: '🌱',
    target: 1,
    value: (d) => (hasComebackStreak(d) ? 1 : 0),
  },
  {
    id: 'dedicated',
    name: 'Dedicated',
    description: 'Stay active 3 months in a row',
    icon: '🏛️',
    target: 3,
    value: (d) => maxConsecutiveActiveMonths(d),
  },
  {
    id: 'perfectionist',
    name: 'Perfectionist',
    description: 'Complete 10 sessions in one day',
    icon: '✨',
    target: 10,
    value: (d) => maxSessionsInOneDay(d),
  },
  {
    id: 'marathon',
    name: 'Marathon',
    description: 'Complete a single 50+ minute session',
    icon: '🏃',
    target: 50,
    value: (d) => Math.max(0, ...validSessions(d).map((s) => s.minutes)),
  },
];

export const ACHIEVEMENT_IDS = METRICS.map((m) => m.id);

function progressFor(metric: number, target: number): number {
  if (target <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((metric / target) * 100)));
}

/**
 * Recomputes achievement state. Already unlocked achievements keep their
 * original timestamp; newly earned ones get `now`. Progress on locked badges
 * is updated from current sessions.
 */
export function evaluateAchievements(
  data: AppData,
  now: Date | string = new Date(),
): Record<string, Achievement> {
  const nowDate = new Date(now);
  const streaks = computeStreaks(data, nowDate);
  const unlockedAtNow = nowDate.toISOString();
  const prev = data.achievements ?? {};
  const result: Record<string, Achievement> = {};

  for (const def of METRICS) {
    const metric = def.value(data, streaks, nowDate);
    const existing = prev[def.id];
    const unlockedAt =
      existing?.unlockedAt ?? (metric >= def.target ? unlockedAtNow : null);
    result[def.id] = {
      id: def.id,
      name: def.name,
      description: def.description,
      icon: def.icon,
      unlockedAt,
      progress: unlockedAt ? 100 : progressFor(metric, def.target),
    };
  }
  return result;
}

/** Achievement ids that became unlocked between two states. */
export function newlyUnlocked(
  before: Record<string, Achievement> | undefined,
  after: Record<string, Achievement>,
): Achievement[] {
  return Object.values(after).filter((a) => a.unlockedAt && !before?.[a.id]?.unlockedAt);
}
