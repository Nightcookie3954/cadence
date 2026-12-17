import type { Item } from '../types';
import {
  diffDays,
  formatFriendly,
  formatShort,
  formatWithWeekday,
  relativeDayLabel,
} from '../lib/dates';
import { describeRecurrence } from '../lib/recurrence';
import { Icon } from './Icons';
import { PhotoThumb } from './PhotoThumb';

interface Props {
  item: Item;
  today: string;
  onToggle: (item: Item) => void;
  onEdit: (item: Item) => void;
}

function overdueLabel(days: number): string {
  return days === 1 ? 'Overdue by 1 day' : `Overdue by ${days} days`;
}

/** Shared row for deadlines and recurring items, with status pills and a done check. */
export function TaskRow({ item, today, onToggle, onEdit }: Props) {
  const done = item.kind === 'deadline' && Boolean(item.completedAt);
  const overdue = !done && item.dueDate < today;
  const delta = diffDays(item.dueDate, today);
  const refYear = Number(today.slice(0, 4));

  let statusPill: { className: string; label: string } | null = null;
  if (done) {
    statusPill = { className: 'pill pill-sage', label: `Done · ${formatShort(item.dueDate, refYear)}` };
  } else if (item.kind === 'deadline') {
    if (overdue) {
      statusPill = { className: 'pill pill-danger', label: overdueLabel(-delta) };
    } else if (delta === 0) {
      statusPill = {
        className: 'pill pill-coral',
        label: item.dueTime ? `Today · ${item.dueTime}` : 'Due today',
      };
    } else if (delta === 1) {
      statusPill = {
        className: 'pill pill-amber',
        label: item.dueTime ? `Tomorrow · ${item.dueTime}` : 'Tomorrow',
      };
    } else {
      statusPill = {
        className: 'pill pill-neutral',
        label: `${formatWithWeekday(item.dueDate, refYear)}${item.dueTime ? ` · ${item.dueTime}` : ''}`,
      };
    }
  } else {
    if (overdue) {
      statusPill = { className: 'pill pill-danger', label: overdueLabel(-delta) };
    } else if (delta === 0) {
      statusPill = {
        className: 'pill pill-coral',
        label: item.dueTime ? `Due today · ${item.dueTime}` : 'Due today',
      };
    } else if (delta === 1) {
      statusPill = { className: 'pill pill-amber', label: 'Tomorrow' };
    } else {
      statusPill = {
        className: 'pill pill-neutral',
        label: `${formatFriendly(item.dueDate, today)} · ${relativeDayLabel(item.dueDate, today)}`,
      };
    }
  }

  const toggleLabel =
    item.kind === 'recurring'
      ? `Mark "${item.title}" done and schedule the next one`
      : done
        ? `Mark "${item.title}" as not done`
        : `Mark "${item.title}" done`;

  return (
    <article className={`task${overdue ? ' overdue' : ''}${done ? ' done' : ''}`}>
      <button
        type="button"
        className={`check${done ? ' checked' : ''}`}
        aria-label={toggleLabel}
        aria-pressed={done}
        onClick={() => onToggle(item)}
      >
        <Icon name="check" size={15} strokeWidth={3} />
      </button>
      <div
        className="task-main"
        role="button"
        tabIndex={0}
        aria-label={`Edit "${item.title}"`}
        onClick={() => onEdit(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEdit(item);
          }
        }}
      >
        <div className="task-title">{item.title}</div>
        <div className="task-meta">
          {statusPill ? <span className={statusPill.className}>{statusPill.label}</span> : null}
          {item.kind === 'recurring' && item.recurrence ? (
            <span className="pill pill-plain">
              <Icon name="repeat" size={12} strokeWidth={2.2} />
              {describeRecurrence(item.recurrence)}
            </span>
          ) : null}
          {item.reminderOffsetMinutes != null && !done ? (
            <span className="meta-icon" title="Reminder set" aria-label="Reminder set">
              <Icon name="bell" size={13} strokeWidth={2} />
            </span>
          ) : null}
        </div>
        {item.notes && !done ? <p className="task-note">{item.notes}</p> : null}
      </div>
      {item.hasPhoto ? <PhotoThumb id={item.id} /> : null}
    </article>
  );
}
