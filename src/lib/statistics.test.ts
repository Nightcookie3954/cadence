import { describe, expect, it } from 'vitest';
import type { AppData, StudySession, Subject } from '../types';
import { emptyData } from './storage';
import {
  getLast7Days,
  getOverallStats,
  getSubjectStats,
  getWeekCompletions,
  getWeekSubjectBreakdown,
} from './statistics';

function session(
  date: string,
  hour: number,
  minutes: number,
  subjectId: string,
  subjectName: string,
  id: string,
): StudySession {
  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(y, m - 1, d, hour, 0, 0, 0);
  return {
    id,
    subjectId,
    subjectName,
    minutes,
    startedAt: start.toISOString(),
    endedAt: new Date(start.getTime() + minutes * 60_000).toISOString(),
  };
}

const subjects: Subject[] = [
  { id: 'math', name: 'Maths', color: '#2f6b5e', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'eng', name: 'English', color: '#3f5f9e', createdAt: '2026-01-01T00:00:00.000Z' },
];

function dataWith(sessions: StudySession[]): AppData {
  return { ...emptyData(), subjects, sessions };
}

const now = new Date(2026, 11, 17, 12, 0, 0); // Thu 2026-12-17, week starts Mon 14th

describe('statistics', () => {
  it('returns zeros when there are no sessions', () => {
    const data = dataWith([]);
    expect(getOverallStats(data)).toEqual({
      totalMinutes: 0,
      totalSessions: 0,
      avgSessionMinutes: 0,
      bestSessionMinutes: 0,
      bestDayMinutes: 0,
      bestDayOfWeek: null,
      activeDays: 0,
      bestStartHour: null,
      bestStartHourMinutes: 0,
    });
    expect(getSubjectStats(data, now)).toEqual([]);
    expect(getWeekSubjectBreakdown(data, now)).toEqual([]);
    expect(getLast7Days(data, now)).toHaveLength(7);
    expect(getLast7Days(data, now).every((p) => p.minutes === 0)).toBe(true);
  });

  it('computes subject totals, week minutes and best day', () => {
    const data = dataWith([
      session('2026-12-10', 9, 30, 'math', 'Maths', 's1'),
      session('2026-12-14', 9, 25, 'math', 'Maths', 's2'),
      session('2026-12-15', 17, 50, 'eng', 'English', 's3'),
      session('2026-12-15', 18, 25, 'math', 'Maths', 's4'),
      session('2026-12-17', 10, 25, 'math', 'Maths', 's5'),
    ]);
    const stats = getSubjectStats(data, now);
    expect(stats).toHaveLength(2);
    expect(stats[0]).toMatchObject({
      subjectId: 'math',
      subjectName: 'Maths',
      color: '#2f6b5e',
      totalMinutes: 105,
      sessions: 4,
      weekMinutes: 75,
      bestDayMinutes: 30,
    });
    expect(stats[1]).toMatchObject({
      subjectId: 'eng',
      totalMinutes: 50,
      sessions: 1,
      weekMinutes: 50,
      bestDayMinutes: 50,
    });
  });

  it('computes overall totals, best day of week and best day minutes', () => {
    const data = dataWith([
      session('2026-12-14', 9, 25, 'math', 'Maths', 's1'),
      session('2026-12-15', 9, 50, 'eng', 'English', 's2'),
      session('2026-12-15', 11, 50, 'math', 'Maths', 's3'), // Tuesday = 100 min
      session('2026-12-17', 9, 25, 'math', 'Maths', 's4'),
    ]);
    expect(getOverallStats(data)).toEqual({
      totalMinutes: 150,
      totalSessions: 4,
      avgSessionMinutes: 38,
      bestSessionMinutes: 50,
      bestDayMinutes: 100,
      bestDayOfWeek: 'Tuesday',
      activeDays: 3,
      bestStartHour: 9,
      bestStartHourMinutes: 100,
    });
  });

  it('finds the peak start hour and counts completions in the current week', () => {
    const data: AppData = {
      ...dataWith([
        session('2026-12-14', 9, 25, 'math', 'Maths', 's1'),
        session('2026-12-15', 19, 50, 'math', 'Maths', 's2'),
        session('2026-12-16', 19, 25, 'eng', 'English', 's3'),
      ]),
      completions: [
        {
          id: 'c1',
          itemId: 'i1',
          kind: 'deadline',
          title: 'Essay',
          dueDate: '2026-12-17',
          completedAt: new Date(2026, 11, 17, 12).toISOString(),
        },
        {
          id: 'c2',
          itemId: 'i2',
          kind: 'recurring',
          title: 'Plants',
          dueDate: '2026-12-17',
          completedAt: new Date(2026, 11, 14, 8).toISOString(),
        },
        {
          id: 'c3',
          itemId: 'i3',
          kind: 'recurring',
          title: 'Plants',
          dueDate: '2026-12-13',
          completedAt: new Date(2026, 11, 13, 8).toISOString(), // last week
        },
      ],
    };
    const overall = getOverallStats(data);
    expect(overall.bestStartHour).toBe(19);
    expect(overall.bestStartHourMinutes).toBe(75);
    expect(getWeekCompletions(data, now)).toEqual({ deadlines: 1, routines: 1, total: 2 });
  });

  it('returns the last 7 days ending today', () => {
    const data = dataWith([
      session('2026-12-10', 9, 25, 'math', 'Maths', 'old'), // outside window (8 days before)
      session('2026-12-11', 9, 25, 'math', 'Maths', 'first'),
      session('2026-12-17', 9, 50, 'eng', 'English', 'today'),
    ]);
    const days = getLast7Days(data, now);
    expect(days[0]).toEqual({ day: '2026-12-11', minutes: 25 });
    expect(days[days.length - 1]).toEqual({ day: '2026-12-17', minutes: 50 });
    expect(days.find((p) => p.day === '2026-12-16')?.minutes).toBe(0);
  });

  it('builds the current week subject breakdown only', () => {
    const data = dataWith([
      session('2026-12-13', 9, 50, 'math', 'Maths', 'lastweek'),
      session('2026-12-14', 9, 25, 'math', 'Maths', 's1'),
      session('2026-12-15', 9, 50, 'eng', 'English', 's2'),
      session('2026-12-16', 9, 25, 'math', 'Maths', 's3'),
    ]);
    expect(getWeekSubjectBreakdown(data, now)).toEqual([
      { id: 'math', name: 'Maths', color: '#2f6b5e', minutes: 50 },
      { id: 'eng', name: 'English', color: '#3f5f9e', minutes: 50 },
    ]);
  });

  it('falls back to the session name when the subject was deleted', () => {
    const data: AppData = {
      ...emptyData(),
      sessions: [session('2026-12-17', 9, 25, 'gone', 'Chemistry', 's1')],
    };
    const [stat] = getSubjectStats(data, now);
    expect(stat.subjectName).toBe('Chemistry');
    expect(stat.color).toBe('#7d8a84');
  });
});
