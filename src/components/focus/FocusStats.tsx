import { useMemo } from 'react';
import type { StudySession, Subject } from '../../types';
import { diffDays, formatMinutes, formatShort, toDateStr } from '../../lib/dates';
import { Icon } from '../Icons';

const FALLBACK_COLOR = '#7d8a84';

interface Props {
  sessions: StudySession[];
  subjects: Subject[];
  today: string;
  onDeleteSession: (id: string) => void;
}

/** Recent focus session history shown below the timer. */
export function FocusStats({ sessions, subjects, today, onDeleteSession }: Props) {
  const recent = useMemo(
    () => [...sessions].sort((a, b) => b.endedAt.localeCompare(a.endedAt)).slice(0, 8),
    [sessions],
  );

  if (sessions.length === 0) return null;

  const sessionDateLabel = (s: { startedAt: string }) => {
    const day = toDateStr(new Date(s.startedAt));
    const delta = diffDays(day, today);
    if (delta === 0) return 'Today';
    if (delta === -1) return 'Yesterday';
    return formatShort(day, Number(today.slice(0, 4)));
  };

  return (
    <section className="section">
      <div className="section-head">
        <h2 className="section-title">Recent sessions</h2>
      </div>
      <div className="list">
        {recent.map((s) => {
          const color = subjects.find((sub) => sub.id === s.subjectId)?.color ?? FALLBACK_COLOR;
          return (
            <article className="session-row" key={s.id}>
              <span className="dot dot-lg" style={{ background: color }} />
              <div className="session-main">
                <span className="session-name">{s.subjectName}</span>
                <span className="session-when">{sessionDateLabel(s)}</span>
              </div>
              <span className="session-min">{formatMinutes(s.minutes)}</span>
              <button
                type="button"
                className="icon-btn icon-btn-small icon-btn-quiet"
                aria-label={`Delete ${s.subjectName} session from ${sessionDateLabel(s)}`}
                onClick={() => onDeleteSession(s.id)}
              >
                <Icon name="close" size={15} />
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
