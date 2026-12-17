import type { Achievement } from '../types';

interface Props {
  achievements: Achievement[];
}

/** Grid of unlocked (colored) and locked (gray, with progress) achievement badges. */
export function AchievementsShelf({ achievements }: Props) {
  const unlockedCount = achievements.filter((a) => a.unlockedAt).length;

  return (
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
              <li key={ach.id} className={`achievement-badge${unlocked ? ' unlocked' : ' locked'}`}>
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
  );
}
