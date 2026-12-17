import { useEffect } from 'react';
import type { Achievement } from '../types';
import { Icon } from './Icons';

interface Props {
  achievement: Achievement;
  onDismiss: () => void;
}

/** One achievement-themed toast at a time; auto-dismisses after a few seconds. */
export function AchievementToast({ achievement, onDismiss }: Props) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 3500);
    return () => window.clearTimeout(timer);
  }, [achievement.id, onDismiss]);

  return (
    <div className="achievement-toast" role="status" aria-live="polite" aria-atomic="true">
      <span className="achievement-toast-icon" aria-hidden="true">
        {achievement.icon}
      </span>
      <div className="achievement-toast-body">
        <span className="achievement-toast-kicker">Achievement unlocked</span>
        <strong className="achievement-toast-name">{achievement.name}</strong>
        <span className="achievement-toast-desc">{achievement.description}</span>
      </div>
      <button
        type="button"
        className="icon-btn icon-btn-small icon-btn-quiet achievement-toast-close"
        onClick={onDismiss}
        aria-label="Dismiss achievement"
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
