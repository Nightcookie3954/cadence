import { useMemo } from 'react';
import { useApp } from '../store/AppStore';
import { computeStreaks } from '../lib/achievements';

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function StatsView() {
  const { data } = useApp();
  const streaks = useMemo(() => computeStreaks(data), [data]);
  const achievements = useMemo(
    () => Object.values(data.achievements).sort((a, b) => Number(Boolean(b.unlockedAt)) - Number(Boolean(a.unlockedAt))),
    [data.achievements],
  );
  const unlockedCount = achievements.filter((a) => a.unlockedAt).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">{plural(streaks.dailyStreak, 'day')} in a row</p>
          <h1 className="page-title">Stats</h1>
          <p className="page-sub">Your effort, streaks and milestones — all on this device.</p>
        </div>
      </header>

      <section className="section section-tight" aria-labelledby="streaks-title">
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
          A day counts once you log a focus session. Current streaks include today; missed days reset the run.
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
