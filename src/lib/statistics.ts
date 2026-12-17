import type { AppData, StudySession } from '../types';
import { addDays, startOfWeek, todayStr } from './dates';
import { completionDay, sessionDay } from './achievements';

const FALLBACK_COLOR = '#7d8a84';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface SubjectStats {
  subjectId: string;
  subjectName: string;
  color: string;
  totalMinutes: number;
  sessions: number;
  weekMinutes: number;
  bestDayMinutes: number;
}

export interface OverallStats {
  totalMinutes: number;
  totalSessions: number;
  avgSessionMinutes: number;
  bestSessionMinutes: number;
  bestDayMinutes: number;
  bestDayOfWeek: string | null;
  activeDays: number;
  /** Local hour (0-23) with the most focus minutes, or null with no sessions. */
  bestStartHour: number | null;
  bestStartHourMinutes: number;
}

export interface WeekCompletionStats {
  deadlines: number;
  routines: number;
  total: number;
}

export interface DailyPoint {
  day: string;
  minutes: number;
}

export interface WeekSubject {
  id: string;
  name: string;
  color: string;
  minutes: number;
}

function validSessions(data: AppData): StudySession[] {
  return data.sessions.filter((s) => Number.isFinite(new Date(s.startedAt).getTime()));
}

function subjectMeta(
  data: AppData,
  session: StudySession,
): { name: string; color: string } {
  const subject = data.subjects.find((sub) => sub.id === session.subjectId);
  return {
    name: subject?.name ?? session.subjectName ?? 'Unknown',
    color: subject?.color ?? FALLBACK_COLOR,
  };
}

/** Per-subject totals, current-week minutes and best single-day minutes. */
export function getSubjectStats(data: AppData, now: Date = new Date()): SubjectStats[] {
  const today = todayStr(now);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const bySubject = new Map<
    string,
    SubjectStats & { dayTotals: Map<string, number> }
  >();

  for (const session of validSessions(data)) {
    const day = sessionDay(session);
    const meta = subjectMeta(data, session);
    let entry = bySubject.get(session.subjectId);
    if (!entry) {
      entry = {
        subjectId: session.subjectId,
        subjectName: meta.name,
        color: meta.color,
        totalMinutes: 0,
        sessions: 0,
        weekMinutes: 0,
        bestDayMinutes: 0,
        dayTotals: new Map(),
      };
      bySubject.set(session.subjectId, entry);
    }
    entry.totalMinutes += session.minutes;
    entry.sessions += 1;
    if (day >= weekStart && day <= weekEnd) entry.weekMinutes += session.minutes;
    const dayTotal = (entry.dayTotals.get(day) ?? 0) + session.minutes;
    entry.dayTotals.set(day, dayTotal);
    entry.bestDayMinutes = Math.max(entry.bestDayMinutes, dayTotal);
  }

  return [...bySubject.values()]
    .map(({ dayTotals: _dayTotals, ...stat }) => stat)
    .sort((a, b) => b.totalMinutes - a.totalMinutes || a.subjectName.localeCompare(b.subjectName));
}

export function getOverallStats(data: AppData): OverallStats {
  const sessions = validSessions(data);
  if (sessions.length === 0) {
    return {
      totalMinutes: 0,
      totalSessions: 0,
      avgSessionMinutes: 0,
      bestSessionMinutes: 0,
      bestDayMinutes: 0,
      bestDayOfWeek: null,
      activeDays: 0,
      bestStartHour: null,
      bestStartHourMinutes: 0,
    };
  }

  let totalMinutes = 0;
  let bestSessionMinutes = 0;
  const byDay = new Map<string, number>();
  const byWeekday = new Map<number, number>();
  const byHour = new Map<number, number>();

  for (const session of sessions) {
    totalMinutes += session.minutes;
    bestSessionMinutes = Math.max(bestSessionMinutes, session.minutes);
    const started = new Date(session.startedAt);
    const day = sessionDay(session);
    byDay.set(day, (byDay.get(day) ?? 0) + session.minutes);
    const weekday = started.getDay();
    byWeekday.set(weekday, (byWeekday.get(weekday) ?? 0) + session.minutes);
    const hour = started.getHours();
    byHour.set(hour, (byHour.get(hour) ?? 0) + session.minutes);
  }

  let bestWeekday: number | null = null;
  let bestWeekdayMinutes = -1;
  for (let day = 0; day < 7; day += 1) {
    const minutes = byWeekday.get(day) ?? 0;
    if (minutes > bestWeekdayMinutes && minutes > 0) {
      bestWeekdayMinutes = minutes;
      bestWeekday = day;
    }
  }

  let bestStartHour: number | null = null;
  let bestStartHourMinutes = 0;
  for (let hour = 0; hour < 24; hour += 1) {
    const minutes = byHour.get(hour) ?? 0;
    if (minutes > bestStartHourMinutes) {
      bestStartHourMinutes = minutes;
      bestStartHour = hour;
    }
  }

  return {
    totalMinutes,
    totalSessions: sessions.length,
    avgSessionMinutes: Math.round(totalMinutes / sessions.length),
    bestSessionMinutes,
    bestDayMinutes: Math.max(0, ...byDay.values()),
    bestDayOfWeek: bestWeekday === null ? null : WEEKDAYS[bestWeekday],
    activeDays: byDay.size,
    bestStartHour,
    bestStartHourMinutes,
  };
}

/** Focus minutes for the last 7 calendar days, oldest first, ending today. */
export function getLast7Days(data: AppData, now: Date = new Date()): DailyPoint[] {
  const today = todayStr(now);
  const byDay = new Map<string, number>();
  for (const session of validSessions(data)) {
    const day = sessionDay(session);
    byDay.set(day, (byDay.get(day) ?? 0) + session.minutes);
  }
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6);
    return { day, minutes: byDay.get(day) ?? 0 };
  });
}

/** Deadlines and routines ticked off in the current Monday-based week. */
export function getWeekCompletions(
  data: AppData,
  now: Date = new Date(),
): WeekCompletionStats {
  const today = todayStr(now);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  let deadlines = 0;
  let routines = 0;
  for (const completion of data.completions) {
    const day = completionDay(completion);
    if (!day || day < weekStart || day > weekEnd) continue;
    if (completion.kind === 'recurring') routines += 1;
    else deadlines += 1;
  }
  return { deadlines, routines, total: deadlines + routines };
}

/** Current Monday-based week's focus minutes grouped by subject. */
export function getWeekSubjectBreakdown(data: AppData, now: Date = new Date()): WeekSubject[] {
  const today = todayStr(now);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const bySubject = new Map<string, WeekSubject>();
  for (const session of validSessions(data)) {
    const day = sessionDay(session);
    if (day < weekStart || day > weekEnd) continue;
    const meta = subjectMeta(data, session);
    const entry = bySubject.get(session.subjectId) ?? {
      id: session.subjectId,
      name: meta.name,
      color: meta.color,
      minutes: 0,
    };
    entry.minutes += session.minutes;
    bySubject.set(session.subjectId, entry);
  }
  return [...bySubject.values()].sort((a, b) => b.minutes - a.minutes);
}
