import { useState } from 'react';
import type { Item } from '../types';
import { useApp } from '../store/AppStore';
import { addDays, todayStr } from '../lib/dates';
import { EmptyState } from './EmptyState';
import { Icon } from './Icons';
import { TaskRow } from './TaskRow';

interface Props {
  onAdd: () => void;
  onEditItem: (item: Item) => void;
}

function isDone(item: Item): boolean {
  return Boolean(item.completedAt);
}

export function DeadlinesView({ onAdd, onEditItem }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const [filter, setFilter] = useState<'open' | 'done'>('open');

  const deadlines = data.items.filter((i) => i.kind === 'deadline');
  const open = deadlines.filter((i) => !isDone(i));
  const done = deadlines
    .filter(isDone)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

  const sortItems = (list: Item[]) =>
    [...list].sort(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) ||
        (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99') ||
        a.title.localeCompare(b.title),
    );

  const weekEnd = addDays(today, 7);
  const groups: { key: string; title: string; items: Item[]; tone?: string }[] = [
    { key: 'overdue', title: 'Overdue', items: sortItems(open.filter((i) => i.dueDate < today)), tone: 'danger' },
    { key: 'today', title: 'Today', items: sortItems(open.filter((i) => i.dueDate === today)) },
    {
      key: 'tomorrow',
      title: 'Tomorrow',
      items: sortItems(open.filter((i) => i.dueDate === addDays(today, 1))),
    },
    {
      key: 'week',
      title: 'Next 7 days',
      items: sortItems(open.filter((i) => i.dueDate > addDays(today, 1) && i.dueDate <= weekEnd)),
    },
    { key: 'later', title: 'Later', items: sortItems(open.filter((i) => i.dueDate > weekEnd)) },
  ].filter((g) => g.items.length > 0);

  const toggle = (item: Item) =>
    dispatch({ type: 'toggleItem', id: item.id, now: new Date().toISOString(), today });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">One-off things</p>
          <h1 className="page-title">Deadlines</h1>
          <p className="page-sub">Dated things you only need to do once.</p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="icon-btn icon-btn-accent"
            onClick={onAdd}
            aria-label="Add deadline"
          >
            <Icon name="plus" size={22} />
          </button>
        </div>
      </header>

      {deadlines.length > 0 ? (
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Filter deadlines">
            <button
              type="button"
              className={filter === 'open' ? 'active' : ''}
              onClick={() => setFilter('open')}
            >
              Open · {open.length}
            </button>
            <button
              type="button"
              className={filter === 'done' ? 'active' : ''}
              onClick={() => setFilter('done')}
            >
              Completed · {done.length}
            </button>
          </div>
        </div>
      ) : null}

      {filter === 'open' ? (
        groups.length > 0 ? (
          groups.map((g) => (
            <section className="section section-tight" key={g.key}>
              <div className="section-head">
                <h2 className={`group-title${g.tone === 'danger' ? ' danger' : ''}`}>{g.title}</h2>
                <span className="section-count">{g.items.length}</span>
              </div>
              <div className="list">
                {g.items.map((item) => (
                  <TaskRow key={item.id} item={item} today={today} onToggle={toggle} onEdit={onEditItem} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <EmptyState
            icon="flag"
            title={deadlines.length === 0 ? 'No deadlines yet' : 'Nothing open'}
            text={
              deadlines.length === 0
                ? 'An essay, an invoice, returning library books — anything with a date belongs here.'
                : 'Everything is ticked off. Add the next thing when it comes up.'
            }
            action={
              <button type="button" className="btn btn-primary" onClick={onAdd}>
                <Icon name="plus" size={18} />
                Add a deadline
              </button>
            }
          />
        )
      ) : done.length > 0 ? (
        <section className="section section-tight">
          <div className="list">
            {done.map((item) => (
              <TaskRow key={item.id} item={item} today={today} onToggle={toggle} onEdit={onEditItem} />
            ))}
          </div>
          <p className="section-foot">Tick something to move it back to open.</p>
        </section>
      ) : (
        <EmptyState
          icon="check"
          tone="sage"
          title="Nothing completed yet"
          text="Tick a deadline off and it will rest here for reference."
        />
      )}
    </div>
  );
}
