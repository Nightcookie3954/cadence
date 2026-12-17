import { useMemo } from 'react';
import type { Calendar, CalendarEvent, Item } from '../../types';
import {
  collectScheduleOccurrences,
  endOfDayMs,
  formatTimeRange,
  matchesScheduleQuery,
  startOfDayMs,
  type ScheduleOccurrence,
} from '../../lib/calendarEvents';
import {
  addDays,
  diffDays,
  formatShort,
  formatWithWeekday,
} from '../../lib/dates';
import { EmptyState } from '../EmptyState';
import { Icon } from '../Icons';
import { TaskRow } from '../TaskRow';

export type AgendaFilter = 'all' | 'events' | 'deadlines' | 'routines';

interface Props {
  events: CalendarEvent[];
  calendars: Calendar[];
  items: Item[];
  filter: AgendaFilter;
  query: string;
  today: string;
  cursor: string;
  onEditEvent: (event: CalendarEvent) => void;
  onEditItem: (item: Item) => void;
  onToggleItem: (item: Item) => void;
}

const AGENDA_DAYS = 90;

interface AgendaGroup {
  key: string;
  title: string;
  events: ScheduleOccurrence[];
  items: Item[];
}

function sortItems(a: Item, b: Item): number {
  return (
    a.dueDate.localeCompare(b.dueDate) ||
    (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99') ||
    a.title.localeCompare(b.title)
  );
}

function groupTitle(key: string, today: string): string {
  if (key === 'overdue') return 'Overdue';
  if (key === 'completed') return 'Completed';
  const refYear = Number(today.slice(0, 4));
  const delta = diffDays(key, today);
  if (delta === 0) return `Today · ${formatShort(key, refYear)}`;
  if (delta === 1) return `Tomorrow · ${formatShort(key, refYear)}`;
  return formatWithWeekday(key, refYear);
}

export function AgendaList({
  events,
  calendars,
  items,
  filter,
  query,
  today,
  cursor,
  onEditEvent,
  onEditItem,
  onToggleItem,
}: Props) {
  const groups = useMemo(() => {
    const includeEvents = filter === 'all' || filter === 'events';
    const includeDeadlines = filter === 'all' || filter === 'deadlines';
    const includeRoutines = filter === 'all' || filter === 'routines';
    const q = query.trim().toLowerCase();

    const rangeStart = startOfDayMs(cursor);
    const rangeEnd = endOfDayMs(addDays(cursor, AGENDA_DAYS - 1));

    const eventOccurrences: ScheduleOccurrence[] = includeEvents
      ? collectScheduleOccurrences(events, [], calendars, rangeStart, rangeEnd).filter((occ) =>
          matchesScheduleQuery(occ, query),
        )
      : [];

    const itemGroups: Item[] = items.filter((item) => {
      if (item.kind === 'deadline' && !includeDeadlines) return false;
      if (item.kind === 'recurring' && !includeRoutines) return false;
      if (!q) return true;
      return `${item.title} ${item.notes}`.toLowerCase().includes(q);
    });

    const map = new Map<string, AgendaGroup>();
    const touch = (key: string): AgendaGroup => {
      let group = map.get(key);
      if (!group) {
        group = { key, title: groupTitle(key, today), events: [], items: [] };
        map.set(key, group);
      }
      return group;
    };

    for (const occ of eventOccurrences) {
      touch(occ.startDate).events.push(occ);
    }

    for (const item of itemGroups) {
      const done = item.kind === 'deadline' && Boolean(item.completedAt);
      const key = done ? 'completed' : item.dueDate < today ? 'overdue' : item.dueDate;
      touch(key).items.push(item);
    }

    const ordered = [...map.values()];
    for (const group of ordered) {
      group.events.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
      group.items.sort(sortItems);
    }
    ordered.sort((a, b) => {
      const rank = (key: string) => (key === 'overdue' ? -1 : key === 'completed' ? 1 : 0);
      if (rank(a.key) !== rank(b.key)) return rank(a.key) - rank(b.key);
      if (a.key === 'overdue' || a.key === 'completed') return 0;
      return a.key.localeCompare(b.key);
    });
    return ordered;
  }, [events, calendars, items, filter, query, today, cursor]);

  if (groups.length === 0) {
    return (
      <EmptyState
        icon="calendar"
        title={query.trim() ? 'No matches' : 'Nothing on the schedule'}
        text={
          query.trim()
            ? 'Try a different search, or clear it to see everything again.'
            : 'Add an event, deadline or routine above. They all show up together here.'
        }
      />
    );
  }

  return (
    <div className="agenda-view">
      {groups.map((group) => (
        <section className="section section-tight agenda-group" key={group.key}>
          <div className="section-head">
            <h2 className={`group-title${group.key === 'overdue' ? ' danger' : ''}`}>
              {group.title}
            </h2>
            <span className="section-count">{group.events.length + group.items.length}</span>
          </div>
          <div className="list">
            {group.events.map((occ) => {
              const event = occ.event;
              if (!event) return null;
              const calendar = calendars.find((c) => c.id === event.calendarId);
              const timeLabel = formatTimeRange(occ.start, occ.end, occ.allDay);
              return (
                <button
                  key={occ.key}
                  type="button"
                  className="agenda-event"
                  onClick={() => onEditEvent(event)}
                  aria-label={`Edit event "${event.title}"`}
                >
                  <span
                    className="agenda-event-bar"
                    style={{ background: occ.color }}
                    aria-hidden="true"
                  />
                  <span className="agenda-event-body">
                    <span className="agenda-event-top">
                      <strong>{event.title}</strong>
                      <span className="agenda-event-time">{timeLabel}</span>
                    </span>
                    <span className="agenda-event-meta">
                      {calendar?.name ?? 'Calendar'}
                      {event.location ? ` · ${event.location}` : ''}
                      {event.recurrence ? (
                        <>
                          {' '}
                          <Icon name="repeat" size={11} strokeWidth={2.2} />
                        </>
                      ) : null}
                    </span>
                    {event.description ? (
                      <span className="agenda-event-desc">{event.description}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
            {group.items.map((item) => (
              <TaskRow
                key={item.id}
                item={item}
                today={today}
                onToggle={onToggleItem}
                onEdit={onEditItem}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
