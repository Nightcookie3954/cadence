import { useMemo } from 'react';
import { useApp } from '../store/AppStore';
import { computeStreaks } from '../lib/achievements';
import {
  addDays,
  formatMinutes,
  formatShort,
  startOfWeek,
  todayStr,
  toDateStr,
  weekdayInitial,
} from '../lib/dates';
import {
  getLast7Days,
  getOverallStats,
  getSubjectStats,
  getWeekSubjectBreakdown,
} from '../lib/statistics';

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function StatsView() {
  const { data } = useApp();
  const today = todayStr();
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);

  const streaks = useMemo(() => computeStreaks(data), [data]);
  const overall = useMemo(() => getOverallStats(data), [data]);
  const subjectStats = useMemo(() => getSubjectStats(data), [data]);
  const last7 = useMemo(() => getLast7Days(data), [data]);
  const weekBreakdown = useMemo(() => getWeekSubjectBreakdown(data), [data]);
  const achievements = useMemo(
    () =>
      Object.values(data.achievements).sort(
        (a, b) => Number(Boolean(b.unlockedAt)) - Number(Boolean(a.unlockedAt)),
      ),
    [data.achievements],
  );

  const maxDay = Math.max(1, ...last7.map((p) => p.minutes));
  const maxSubject = Math.max(1, ...weekBreakdown.map((b) => b.minutes));
  const weekTotal = weekBreakdown.reduce((sum, b) => sum + b.minutes, 0);
  const weekSessions = data.sessions.filter((s) => {
    const day = toDateStr(new Date(s.startedAt));
    return day >= weekStart && day <= weekEnd;
  }).length;
  const unlockedCount = achievements.filter((a) => a.unlockedAt).length;
  const hasSessions = overall.totalSessions > 0;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">Your effort so far</p>
          <h1 className="page-title">Stats</h1>
          <p className="page-sub">
            Focus time, streaks and milestones — all stored on this device.
          </p>
        </div>
      </header>

      <section className="section section-tight" aria-labelledby="overview-title">
        <div className="section-head">
          <h2 className="section-title" id="overview-title">
            Overview
          </h2>
          <span className="section-note">
            {overall.totalSessions > 0
              ? `Avg ${formatMinutes(overall.avgSessionMinutes)} · Best ${formatMinutes(overall.bestSessionMinutes)}`
              : 'No sessions yet'}
          </span>
        </div>
        <div className="overview-grid">
          <article className="card overview-card">
            <span className="overview-label">Total focused</span>
            <strong className="overview-value">{formatMinutes(overall.totalMinutes)}</strong>
            <span className="overview-sub">{plural(overall.activeDays, 'active day')}</span>
          </article>
          <article className="card overview-card">
            <span className="overview-label">Sessions</span>
            <strong className="overview-value">{overall.totalSessions}</strong>
            <span className="overview-sub">Avg {formatMinutes(overall.avgSessionMinutes)}</span>
          </article>
          <article className="card overview-card">
            <span className="overview-label">Current streak</span>
            <strong className="overview-value">{plural(streaks.dailyStreak, 'day')}</strong>
            <span className="overview-sub">Best {plural(streaks.dailyStreakBest, 'day')}</span>
          </article>
          <article className="card overview-card">
            <span className="overview-label">Best day</span>
            <strong className="overview-value">
              {overall.bestDayOfWeek ?? '—'}
            </strong>
            <span className="overview-sub">
              {overall.bestDayMinutes > 0
                ? `${formatMinutes(overall.bestDayMinutes)} focused`
                : 'Focus to find out'}
            </span>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="week-chart-title">
        <div className="section-head">
          <h2 className="section-title" id="week-chart-title">
            Last 7 days
          </h2>
          <span className="section-note">
            {formatMinutes(weekTotal)} this week · {weekSessions}{' '}
            {weekSessions === 1 ? 'session' : 'sessions'}
          </span>
        </div>
        {hasSessions ? (
          <div className="card stats-card">
            <div className="bars" role="img" aria-label="Focus minutes over the last 7 days">
              {last7.map(({ day, minutes }) => {
                const heightPct =
                  minutes > 0 ? Math.max(8, Math.round((minutes / maxDay) * 100)) : 0;
                const isToday = day === today;
                return (
                  <div className="bar-col" key={day}>
                    <span className="bar-value">{minutes > 0 ? minutes : ''}</span>
                    <div className="bar-track">
                      <div
                        className={`bar${isToday ? ' today' : ''}`}
                        style={{ height: `${heightPct}%` }}
                        title={`${formatShort(day)}: ${formatMinutes(minutes)}`}
                      />
                    </div>
                    <span className={`bar-label${isToday ? ' today' : ''}`}>
                      {isToday ? 'Today' : weekdayInitial(day)}
                    </span>
                  </div>
                );
              })}
            </div>
            {weekBreakdown.length > 0 ? (
              <div className="breakdown">
                {weekBreakdown.map((b) => (
                  <div className="bd-row" key={b.id}>
                    <span className="dot" style={{ background: b.color }} />
                    <span className="bd-name">{b.name}</span>
                    <div className="bd-track">
                      <div
                        className="bd-fill"
                        style={{
                          width: `${Math.max(6, (b.minutes / maxSubject) * 100)}%`,
                          background: b.color,
                        }}
                      />
                    </div>
                    <span className="bd-val">{formatMinutes(b.minutes)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="stats-empty">No sessions yet this week — the week is still young.</p>
            )}
          </div>
        ) : (
          <div className="card stats-card">
            <p className="stats-empty stats-empty-first">
              Finish a focus session to start charting your week.
            </p>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="subjects-title">
        <div className="section-head">
          <h2 className="section-title" id="subjects-title">
            By subject
          </h2>
          <span className="section-note">{plural(subjectStats.length, 'subject')}</span>
        </div>
        {subjectStats.length > 0 ? (
          <div className="subject-stats-list">
            {subjectStats.map((s) => (
              <article className="card subject-stat-card" key={s.subjectId}>
                <div className="subject-stat-head">
                  <span className="dot dot-lg" style={{ background: s.color }} />
                  <h3 className="subject-stat-name">{s.subjectName}</h3>
                  <strong className="subject-stat-total">{formatMinutes(s.totalMinutes)}</strong>
                </div>
                <dl className="subject-stat-grid">
                  <div>
                    <dt>Sessions</dt>
                    <dd>{s.sessions}</dd>
                  </div>
                  <div>
                    <dt>This week</dt>
                    <dd>{formatMinutes(s.weekMinutes)}</dd>
                  </div>
                  <div>
                    <dt>Best day</dt>
                    <dd>{formatMinutes(s.bestDayMinutes)}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <p className="stats-empty">No subject stats yet — log a focus session first.</p>
        )}
      </section>

      <section className="section" aria-labelledby="streaks-title">
        <div className="section-head">
          <h2 className="section-title" id="streaks-title">
            Your streaks
          </h2>
        </div>
        <div className="streak-grid">
          <article className="card streak-card">
            <span className="streak-head">
              <span className="streak-emoji" aria-hidden="true">
                🔥
              </span>
              Daily streak
            </span>
            <strong className="streak-number">{plural(streaks.dailyStreak, 'day')}</strong>
            <span className="streak-best">Best: {plural(streaks.dailyStreakBest, 'day')}</span>
          </article>
          <article className="card streak-card">
            <span className="streak-head">
              <span className="streak-emoji" aria-hidden="true">
                📈
              </span>
              Weekly streak
            </span>
            <strong className="streak-number">{plural(streaks.weeklyStreak, 'week')}</strong>
            <span className="streak-best">Best: {plural(streaks.weeklyStreakBest, 'week')}</span>
          </article>
        </div>
        <p className="section-foot">
          A day counts once you log a focus session. Current streaks include today; missed days reset
          the run.
        </p>
      </section>

      <section className="section" aria-labelledby="achievements-title">
        <div className="section-head">
          <h2 className="section-title" id="achievements-title">
            Achievements
          </h2>
          <span className="section-note">
            {unlockedCount} of {achievements.length} unlocked
          </span>
        </div>
        {achievements.length > 0 ? (
          <ul className="achievements-grid">
            {achievements.map((ach) => {
              const unlocked = Boolean(ach.unlockedAt);
              return (
                <li
                  key={ach.id}
                  className={`achievement-badge${unlocked ? ' unlocked' : ' locked'}`}
                >
                  <span className="badge-icon" aria-hidden="true">
                    {ach.icon}
                  </span>
                  <span className="badge-name">{ach.name}</span>
                  <span className="badge-desc">{ach.description}</span>
                  {unlocked ? (
                    <span className="badge-state">Unlocked</span>
                  ) : (
                    <span className="badge-progress">
                      <span className="badge-progress-track">
                        <span
                          className="badge-progress-fill"
                          style={{ width: `${ach.progress}%` }}
                          role="progressbar"
                          aria-label={`${ach.name} progress`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={ach.progress}
                        />
                      </span>
                      <span className="badge-progress-label">{ach.progress}%</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="stats-empty">Complete a focus session to start earning achievements.</p>
        )}
      </section>
    </div>
  );
}
