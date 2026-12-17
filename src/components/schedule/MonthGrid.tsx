import { useMemo, type CSSProperties } from 'react';
import type { ScheduleOccurrence } from '../../lib/calendarEvents';
import { occurrencesOnDate } from '../../lib/calendarEvents';
import { formatLong, pad2 } from '../../lib/dates';
import { Icon } from '../Icons';

interface Props {
  days: string[];
  month: number;
  today: string;
  occurrences: ScheduleOccurrence[];
  onNewEvent: (dateStr: string) => void;
  onOpenDay: (dateStr: string) => void;
  onEditOccurrence: (occ: ScheduleOccurrence) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function entryTime(occ: ScheduleOccurrence): string {
  if (occ.allDay) return '';
  const d = new Date(occ.start);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function entryStyle(occ: ScheduleOccurrence): CSSProperties | undefined {
  if (occ.type !== 'event') return undefined;
  return { '--cal-color': occ.color } as CSSProperties;
}

export function MonthGrid({
  days,
  month,
  today,
  occurrences,
  onNewEvent,
  onOpenDay,
  onEditOccurrence,
}: Props) {
  const byDay = useMemo(() => {
    const map = new Map<string, ScheduleOccurrence[]>();
    for (const day of days) map.set(day, occurrencesOnDate(occurrences, day));
    return map;
  }, [days, occurrences]);

  return (
    <div className="month-view">
      <div className="month-weekdays" role="row">
        {WEEKDAYS.map((label) => (
          <span className="month-weekday" key={label} role="columnheader">
            {label}
          </span>
        ))}
      </div>
      <div className="month-grid" role="grid" aria-label="Month calendar">
        {days.map((day) => {
          const date = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
          const entries = byDay.get(day) ?? [];
          const outside = date.getMonth() + 1 !== month;
          const isToday = day === today;
          return (
            <div
              key={day}
              role="gridcell"
              className={`month-cell${outside ? ' outside' : ''}${isToday ? ' today' : ''}`}
              onClick={() => onNewEvent(day)}
              title={`Add event on ${formatLong(day)}`}
            >
              <button
                type="button"
                className="month-daynum"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDay(day);
                }}
                aria-label={`Open ${formatLong(day)}`}
              >
                {date.getDate()}
              </button>
              <div className="month-cell-entries">
                {entries.slice(0, 3).map((occ) => (
                  <button
                    key={occ.key}
                    type="button"
                    className={`month-entry ${occ.type}${occ.completed ? ' done' : ''}`}
                    style={entryStyle(occ)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditOccurrence(occ);
                    }}
                    title={occ.title}
                  >
                    {occ.type === 'event' ? (
                      <span className="entry-dot" aria-hidden="true" />
                    ) : occ.type === 'routine' ? (
                      <Icon name="repeat" size={11} strokeWidth={2.2} />
                    ) : (
                      <Icon name="flag" size={11} strokeWidth={2.2} />
                    )}
                    {!occ.allDay ? <span className="month-entry-time">{entryTime(occ)}</span> : null}
                    <span className="month-entry-title">{occ.title}</span>
                  </button>
                ))}
                {entries.length > 3 ? (
                  <button
                    type="button"
                    className="month-more"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDay(day);
                    }}
                  >
                    +{entries.length - 3} more
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
