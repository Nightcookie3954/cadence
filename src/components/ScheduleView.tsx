import { useMemo, useState } from 'react';
import type { CalendarEvent, Item, ItemKind } from '../types';
import { useApp } from '../store/AppStore';
import {
  addDays,
  addMonths,
  addYears,
  formatLong,
  formatShort,
  startOfWeek,
  todayStr,
} from '../lib/dates';
import {
  allDayEndIso,
  allDayStartIso,
  collectScheduleOccurrences,
  defaultEventTimes,
  endOfDayMs,
  matchesScheduleQuery,
  resolveCalendars,
  startOfDayMs,
  type ScheduleOccurrence,
} from '../lib/calendarEvents';
import { Icon } from './Icons';
import { MonthGrid } from './schedule/MonthGrid';
import { TimeGrid } from './schedule/TimeGrid';
import { YearGrid } from './schedule/YearGrid';
import { AgendaList, type AgendaFilter } from './schedule/AgendaList';
import { CalendarVisibilityPanel } from './schedule/CalendarVisibilityPanel';
import { CalendarManagerModal } from './schedule/CalendarManagerModal';
import { EventModal, type EventDefaults } from './EventModal';

type ScheduleViewMode = 'month' | 'week' | 'day' | 'year' | 'agenda';

interface Props {
  onAddItem: (kind: ItemKind) => void;
  onEditItem: (item: Item) => void;
}

const VIEWS: { id: ScheduleViewMode; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
  { id: 'year', label: 'Year' },
  { id: 'agenda', label: 'Agenda' },
];

const AGENDA_FILTERS: { id: AgendaFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'events', label: 'Events' },
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'routines', label: 'Routines' },
];

interface EventModalState {
  event: CalendarEvent | null;
  defaults?: EventDefaults;
}

interface DateRange {
  start: number;
  end: number;
  days: string[];
}

function buildDays(first: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addDays(first, index));
}

function rangeFor(view: ScheduleViewMode, cursor: string): DateRange {
  const [year, month] = cursor.split('-').map(Number);
  if (view === 'month') {
    const firstOfMonth = `${year}-${String(month).padStart(2, '0')}-01`;
    const first = startOfWeek(firstOfMonth);
    const days = buildDays(first, 42);
    return { start: startOfDayMs(days[0]), end: endOfDayMs(days[days.length - 1]), days };
  }
  if (view === 'week') {
    const first = startOfWeek(cursor);
    const days = buildDays(first, 7);
    return { start: startOfDayMs(days[0]), end: endOfDayMs(days[days.length - 1]), days };
  }
  if (view === 'day') {
    return { start: startOfDayMs(cursor), end: endOfDayMs(cursor), days: [cursor] };
  }
  if (view === 'year') {
    return {
      start: startOfDayMs(`${year}-01-01`),
      end: endOfDayMs(`${year}-12-31`),
      days: [],
    };
  }
  return { start: 0, end: 0, days: [] };
}

function periodLabel(view: ScheduleViewMode, cursor: string, today: string): string {
  const [year, month] = cursor.split('-').map(Number);
  if (view === 'month') {
    return new Date(year, month - 1, 1).toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
  }
  if (view === 'week') {
    const first = startOfWeek(cursor);
    const last = addDays(first, 6);
    return `${formatShort(first, year)} – ${formatShort(last, year)}`;
  }
  if (view === 'day') return `${formatLong(cursor)} ${year}`;
  if (view === 'year') return String(year);
  return cursor === today ? 'Upcoming' : `From ${formatShort(cursor, year)}`;
}

export function ScheduleView({ onAddItem, onEditItem }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const calendars = useMemo(() => resolveCalendars(data.calendars), [data.calendars]);
  const events = data.events ?? [];
  const items = data.items;

  const [view, setView] = useState<ScheduleViewMode>('month');
  const [cursor, setCursor] = useState(today);
  const [query, setQuery] = useState('');
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>('all');
  const [calendarsOpen, setCalendarsOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [eventModal, setEventModal] = useState<EventModalState | null>(null);

  const range = useMemo(() => rangeFor(view, cursor), [view, cursor]);

  const occurrences = useMemo(() => {
    if (view === 'agenda') return [];
    return collectScheduleOccurrences(events, items, calendars, range.start, range.end);
  }, [view, events, items, calendars, range]);

  const filteredOccurrences = useMemo(
    () => occurrences.filter((occ) => matchesScheduleQuery(occ, query)),
    [occurrences, query],
  );

  const preferredCalendarId = () => {
    const local = calendars.filter((calendar) => calendar.source !== 'device');
    const pool = local.length > 0 ? local : calendars;
    return (pool.find((calendar) => calendar.visible) ?? pool[0]).id;
  };

  const openNewEventAt = (dateStr: string, hour = 9) => {
    const times = defaultEventTimes(dateStr, hour);
    setEventModal({
      event: null,
      defaults: {
        start: times.start,
        end: times.end,
        allDay: false,
        calendarId: preferredCalendarId(),
      },
    });
  };

  const openNewAllDay = (dateStr: string) => {
    setEventModal({
      event: null,
      defaults: {
        start: allDayStartIso(dateStr),
        end: allDayEndIso(dateStr),
        allDay: true,
        calendarId: preferredCalendarId(),
      },
    });
  };

  const editOccurrence = (occ: ScheduleOccurrence) => {
    if (occ.type === 'event' && occ.event) {
      setEventModal({ event: occ.event });
    } else if (occ.item) {
      onEditItem(occ.item);
    }
  };

  const openDay = (dateStr: string) => {
    setCursor(dateStr);
    setView('day');
  };

  const shift = (direction: 1 | -1) => {
    if (view === 'month') setCursor(addMonths(cursor, direction));
    else if (view === 'week') setCursor(addDays(cursor, direction * 7));
    else if (view === 'day') setCursor(addDays(cursor, direction));
    else if (view === 'year') setCursor(addYears(cursor, direction));
    else setCursor(addDays(cursor, direction * 30));
  };

  const goToday = () => setCursor(today);

  const toggleCalendar = (calendar: (typeof calendars)[number], visible: boolean) => {
    dispatch({ type: 'updateCalendar', calendar: { ...calendar, visible } });
  };

  const toggleItem = (item: Item) => {
    dispatch({ type: 'toggleItem', id: item.id, now: new Date().toISOString(), today });
  };

  const year = Number(cursor.slice(0, 4));
  const month = Number(cursor.slice(5, 7));

  return (
    <div className="page schedule-page">
      <header className="page-head">
        <div>
          <p className="overline">Calendar</p>
          <h1 className="page-title">Schedule</h1>
          <p className="page-sub">Events, deadlines and routines on one calm calendar.</p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="icon-btn icon-btn-accent"
            onClick={() => openNewEventAt(cursor, 9)}
            aria-label="Add event"
          >
            <Icon name="plus" size={22} />
          </button>
        </div>
      </header>

      <section className="schedule-toolbar" aria-label="Calendar controls">
        <div className="schedule-toolbar-top">
          <div className="schedule-nav">
            <button
              type="button"
              className="icon-btn icon-btn-small"
              onClick={() => shift(-1)}
              aria-label="Previous"
            >
              <Icon name="chevron" size={18} style={{ transform: 'rotate(180deg)' }} />
            </button>
            <button type="button" className="btn btn-soft btn-small" onClick={goToday}>
              Today
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-small"
              onClick={() => shift(1)}
              aria-label="Next"
            >
              <Icon name="chevron" size={18} />
            </button>
          </div>
          <h2 className="schedule-period" aria-live="polite">
            {periodLabel(view, cursor, today)}
          </h2>
        </div>

        <div className="segmented segmented-wide schedule-view-tabs" role="tablist" aria-label="Calendar view">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              className={view === v.id ? 'active' : ''}
              onClick={() => setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div className="schedule-toolbar-row">
          <div className="schedule-search">
            <Icon name="search" size={16} />
            <input
              type="search"
              className="input schedule-search-input"
              placeholder="Search events, deadlines…"
              aria-label="Search schedule"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={`btn btn-soft btn-small schedule-cals-toggle${calendarsOpen ? ' active' : ''}`}
            onClick={() => setCalendarsOpen((open) => !open)}
            aria-expanded={calendarsOpen}
          >
            <span className="calendar-stack-dots" aria-hidden="true">
              {calendars.slice(0, 3).map((calendar) => (
                <span key={calendar.id} style={{ background: calendar.color }} />
              ))}
            </span>
            Calendars
          </button>
        </div>
      </section>

      {calendarsOpen ? (
        <CalendarVisibilityPanel
          calendars={calendars}
          events={events}
          onToggle={toggleCalendar}
          onManage={() => {
            setCalendarsOpen(false);
            setManagerOpen(true);
          }}
          onClose={() => setCalendarsOpen(false)}
        />
      ) : null}

      <div className="schedule-create-row">
        <button
          type="button"
          className="btn btn-soft btn-small"
          onClick={() => openNewEventAt(cursor, 9)}
        >
          <Icon name="plus" size={15} />
          Event
        </button>
        <button
          type="button"
          className="btn btn-soft btn-small"
          onClick={() => onAddItem('deadline')}
        >
          <Icon name="flag" size={15} />
          Deadline
        </button>
        <button
          type="button"
          className="btn btn-soft btn-small"
          onClick={() => onAddItem('recurring')}
        >
          <Icon name="repeat" size={15} />
          Routine
        </button>
      </div>

      {view === 'agenda' ? (
        <div className="agenda-controls">
          <div className="segmented segmented-wide" role="group" aria-label="Filter schedule list">
            {AGENDA_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={agendaFilter === f.id ? 'active' : ''}
                onClick={() => setAgendaFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {view === 'month' ? (
        <MonthGrid
          days={range.days}
          month={month}
          today={today}
          occurrences={filteredOccurrences}
          onNewEvent={(dateStr) => openNewEventAt(dateStr, 9)}
          onOpenDay={openDay}
          onEditOccurrence={editOccurrence}
        />
      ) : null}

      {view === 'week' ? (
        <TimeGrid
          days={range.days}
          today={today}
          occurrences={filteredOccurrences}
          onNewEvent={(dateStr, hour) => openNewEventAt(dateStr, hour)}
          onNewAllDay={openNewAllDay}
          onOpenDay={openDay}
          onEditOccurrence={editOccurrence}
        />
      ) : null}

      {view === 'day' ? (
        <TimeGrid
          days={range.days}
          today={today}
          occurrences={filteredOccurrences}
          onNewEvent={(dateStr, hour) => openNewEventAt(dateStr, hour)}
          onNewAllDay={openNewAllDay}
          onEditOccurrence={editOccurrence}
        />
      ) : null}

      {view === 'year' ? (
        <YearGrid
          year={year}
          today={today}
          occurrences={filteredOccurrences}
          onOpenMonth={(monthIndex) => {
            const first = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
            setCursor(today.startsWith(first.slice(0, 7)) ? today : first);
            setView('month');
          }}
          onOpenDay={openDay}
        />
      ) : null}

      {view === 'agenda' ? (
        <AgendaList
          events={events}
          calendars={calendars}
          items={items}
          filter={agendaFilter}
          query={query}
          today={today}
          cursor={cursor}
          onEditEvent={(event) => setEventModal({ event })}
          onEditItem={onEditItem}
          onToggleItem={toggleItem}
        />
      ) : null}

      {eventModal ? (
        <EventModal
          key={`${eventModal.event?.id ?? 'new'}-${eventModal.defaults?.start ?? ''}`}
          event={eventModal.event}
          calendars={calendars}
          defaults={eventModal.defaults}
          onClose={() => setEventModal(null)}
        />
      ) : null}

      {managerOpen ? <CalendarManagerModal onClose={() => setManagerOpen(false)} /> : null}
    </div>
  );
}
