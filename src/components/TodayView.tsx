import type { Item, TabId } from '../types';
import { useApp } from '../store/AppStore';
import {
  addDays,
  dueTimestamp,
  formatFriendly,
  formatLong,
  formatMinutes,
  formatWithWeekday,
  toDateStr,
  todayStr,
} from '../lib/dates';
import { EmptyState } from './EmptyState';
import { Icon } from './Icons';
import { TaskRow } from './TaskRow';

interface Props {
  onAddDeadline: () => void;
  onEditItem: (item: Item) => void;
  onGoTo: (tab: TabId) => void;
  onOpenSettings: () => void;
}

function isActive(item: Item): boolean {
  return !(item.kind === 'deadline' && item.completedAt);
}

function byDue(a: Item, b: Item): number {
  return (
    a.dueDate.localeCompare(b.dueDate) ||
    dueTimestamp(a.dueDate, a.dueTime) - dueTimestamp(b.dueDate, b.dueTime) ||
    a.title.localeCompare(b.title)
  );
}

export function TodayView({ onAddDeadline, onEditItem, onGoTo, onOpenSettings }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const refYear = Number(today.slice(0, 4));

  const active = data.items.filter(isActive);
  const dueNow = active.filter((i) => i.dueDate <= today).sort(byDue);
  const overdueCount = dueNow.filter((i) => i.dueDate < today).length;

  const weekEnd = addDays(today, 7);
  const upcoming = active
    .filter((i) => i.dueDate > today && i.dueDate <= weekEnd)
    .sort(byDue);

  const nextUp = active.filter((i) => i.dueDate >= today).sort(byDue)[0] ?? null;

  const sessionsToday = data.sessions.filter((s) => toDateStr(new Date(s.startedAt)) === today);
  const focusToday = sessionsToday.reduce((sum, s) => sum + s.minutes, 0);

  const toggle = (item: Item) =>
    dispatch({ type: 'toggleItem', id: item.id, now: new Date().toISOString(), today });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">{formatLong(today)}</p>
          <h1 className="page-title">Today</h1>
          <p className="page-sub">A calm view of what needs you.</p>
        </div>
        <div className="head-actions">
          <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Settings">
            <Icon name="sliders" size={20} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-accent"
            onClick={onAddDeadline}
            aria-label="Add deadline"
          >
            <Icon name="plus" size={22} />
          </button>
        </div>
      </header>

      <section className="hero" aria-label="Today at a glance">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-stats">
          <button type="button" className="hero-stat" onClick={() => onGoTo('focus')}>
            <span className="hero-label">Focus today</span>
            <span className="hero-value">{focusToday > 0 ? formatMinutes(focusToday) : '—'}</span>
            <span className="hero-foot">
              {sessionsToday.length > 0
                ? `${sessionsToday.length} session${sessionsToday.length === 1 ? '' : 's'} logged`
                : 'No sessions yet'}
            </span>
          </button>
          <span className="hero-divider" aria-hidden="true" />
          <button
            type="button"
            className="hero-stat"
            onClick={() =>
              document
                .getElementById('on-your-plate')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          >
            <span className="hero-label">On your plate</span>
            <span className="hero-value">{dueNow.length === 0 ? 'Clear' : dueNow.length}</span>
            <span className="hero-foot">
              {dueNow.length === 0
                ? 'Nothing due today'
                : overdueCount > 0
                  ? `${overdueCount} overdue`
                  : 'Nothing overdue'}
            </span>
          </button>
        </div>
        <div className="hero-next">
          <span className="hero-next-icon" aria-hidden="true">
            <Icon name="calendar" size={16} />
          </span>
          {nextUp ? (
            <span className="hero-next-text">
              Next up · <strong>{nextUp.title}</strong> —{' '}
              {formatFriendly(nextUp.dueDate, today).toLowerCase()}
              {nextUp.dueTime ? `, ${nextUp.dueTime}` : ''}
            </span>
          ) : (
            <span className="hero-next-text">Nothing scheduled. Enjoy the quiet, or add something.</span>
          )}
        </div>
      </section>

      <section className="section" id="on-your-plate">
        <div className="section-head">
          <h2 className="section-title">On your plate</h2>
          {dueNow.length > 0 ? <span className="section-count">{dueNow.length}</span> : null}
        </div>
        {dueNow.length > 0 ? (
          <div className="list">
            {dueNow.map((item) => (
              <TaskRow key={item.id} item={item} today={today} onToggle={toggle} onEdit={onEditItem} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon="leaf"
            tone="sage"
            title={data.items.length === 0 ? 'A fresh start' : 'All clear for today'}
            text={
              data.items.length === 0
                ? 'Add a deadline or a weekly routine, then come back here for a calm daily overview.'
                : 'Nothing is due or overdue. Add something, or put the time into a focus session.'
            }
            action={
              <div className="empty-buttons">
                <button type="button" className="btn btn-soft" onClick={onAddDeadline}>
                  <Icon name="plus" size={17} />
                  Add deadline
                </button>
                <button type="button" className="btn btn-soft" onClick={() => onGoTo('focus')}>
                  <Icon name="focus" size={17} />
                  Start focus
                </button>
              </div>
            }
          />
        )}
      </section>

      {upcoming.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">Coming up</h2>
            <button type="button" className="section-link" onClick={() => onGoTo('deadlines')}>
              See all
            </button>
          </div>
          <div className="list">
            {upcoming.slice(0, 4).map((item) => (
              <TaskRow key={item.id} item={item} today={today} onToggle={toggle} onEdit={onEditItem} />
            ))}
          </div>
          {upcoming.length > 4 ? (
            <p className="section-foot">
              {upcoming.length - 4} more in the next 7 days ·{' '}
              <button type="button" className="inline-link" onClick={() => onGoTo('deadlines')}>
                view deadlines
              </button>
            </p>
          ) : null}
        </section>
      ) : null}

      {upcoming.length > 0 && nextUp && nextUp.dueDate > weekEnd ? (
        <p className="page-foot">
          Later: {nextUp.title} · {formatWithWeekday(nextUp.dueDate, refYear)}
        </p>
      ) : null}
    </div>
  );
}
