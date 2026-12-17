import { useEffect, useRef, useState } from 'react';
import type { Item } from '../types';
import { useApp } from '../store/AppStore';
import { formatFriendly, todayStr } from '../lib/dates';
import { nextOccurrence } from '../lib/recurrence';
import { EmptyState } from './EmptyState';
import { Icon } from './Icons';
import { TaskRow } from './TaskRow';

interface Props {
  onAdd: () => void;
  onEditItem: (item: Item) => void;
}

export function RecurringView({ onAdd, onEditItem }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const recurring = data.items
    .filter((i) => i.kind === 'recurring')
    .sort(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) ||
        (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99') ||
        a.title.localeCompare(b.title),
    );

  const toggle = (item: Item) => {
    const rec = item.recurrence ?? { unit: 'week' as const, interval: 1 };
    const next = nextOccurrence(item.dueDate, rec, today);
    dispatch({ type: 'toggleItem', id: item.id, now: new Date().toISOString(), today });
    setNotice(`Done — “${item.title}” is next due ${formatFriendly(next, today)}.`);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">The stuff that comes back</p>
          <h1 className="page-title">Recurring</h1>
          <p className="page-sub">Tick one off and Cadence rolls it to the next date.</p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="icon-btn icon-btn-accent"
            onClick={onAdd}
            aria-label="Add recurring item"
          >
            <Icon name="plus" size={22} />
          </button>
        </div>
      </header>

      {notice ? (
        <div className="notice" role="status">
          <Icon name="check" size={16} strokeWidth={2.6} />
          <span>{notice}</span>
        </div>
      ) : null}

      {recurring.length > 0 ? (
        <section className="section section-tight">
          <div className="section-head">
            <h2 className="group-title">Routines</h2>
            <span className="section-count">{recurring.length}</span>
          </div>
          <div className="list">
            {recurring.map((item) => (
              <TaskRow key={item.id} item={item} today={today} onToggle={toggle} onEdit={onEditItem} />
            ))}
          </div>
          <p className="section-foot">
            Overdue routines jump straight to their next future date when completed.
          </p>
        </section>
      ) : (
        <EmptyState
          icon="repeat"
          title="No routines yet"
          text="Water the plants, test the smoke alarm, renew your passport — the things that quietly come back around."
          action={
            <button type="button" className="btn btn-primary" onClick={onAdd}>
              <Icon name="plus" size={18} />
              Add a recurring item
            </button>
          }
        />
      )}
    </div>
  );
}
