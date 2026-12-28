import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ScheduleOccurrence } from '../../lib/calendarEvents';
import {
  endOfDayMs,
  formatHourLabel,
  formatTimeRange,
  layoutOverlaps,
  occurrencesOnDate,
  startOfDayMs,
} from '../../lib/calendarEvents';
import { formatLong, weekdayShort } from '../../lib/dates';
import { Icon } from '../Icons';
import { contrastTextColor } from '../../lib/color';

interface Props {
  days: string[];
  today: string;
  occurrences: ScheduleOccurrence[];
  onNewEvent: (dateStr: string, hour: number) => void;
  onNewAllDay: (dateStr: string) => void;
  onOpenDay?: (dateStr: string) => void;
  onEditOccurrence: (occ: ScheduleOccurrence) => void;
}

const HOUR_HEIGHT = 48;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function eventStyle(occ: ScheduleOccurrence, extra: CSSProperties = {}): CSSProperties {
  return {
    '--cal-color': occ.color,
    '--cal-ink': contrastTextColor(occ.color),
    ...extra,
  } as CSSProperties;
}

export function TimeGrid({
  days,
  today,
  occurrences,
  onNewEvent,
  onNewAllDay,
  onOpenDay,
  onEditOccurrence,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Start the day view near the working hours rather than midnight.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7.5 * HOUR_HEIGHT;
  }, [days.length]);

  const layout = useMemo(
    () =>
      days.map((day) => {
        const dayStart = startOfDayMs(day);
        const dayEnd = endOfDayMs(day);
        const timed = occurrences
          .filter((occ) => !occ.allDay && occ.start <= dayEnd && occ.end >= dayStart)
          .map((occ) => {
            const clampedStart = Math.max(occ.start, dayStart);
            const clampedEnd = Math.min(occ.end, dayEnd);
            const startMin = Math.min(1440, Math.max(0, (clampedStart - dayStart) / 60_000));
            const rawEnd = (clampedEnd - dayStart) / 60_000;
            const endMin = Math.min(1440, Math.max(startMin + 20, rawEnd));
            return { occ, startMin, endMin };
          });
        const slots = layoutOverlaps(timed.map((t) => ({ start: t.startMin, end: t.endMin })));
        const timedPositioned = timed.map((t, index) => ({ ...t, ...slots[index] }));
        const allDayEntries = occurrencesOnDate(occurrences, day).filter((occ) => occ.allDay);
        return { day, timed: timedPositioned, allDayEntries };
      }),
    [days, occurrences],
  );

  const gridTemplateColumns = `46px repeat(${days.length}, minmax(0, 1fr))`;
  const nowMinutesInToday = (() => {
    if (!days.includes(today)) return null;
    const start = startOfDayMs(today);
    const end = endOfDayMs(today);
    if (nowMs < start || nowMs > end) return 1440;
    return (nowMs - start) / 60_000;
  })();

  return (
    <div className="time-grid-wrap">
      <div className="tg-head" style={{ gridTemplateColumns }}>
        <span className="tg-corner" aria-hidden="true" />
        {days.map((day) => {
          const [y, m, d] = day.split('-').map(Number);
          const isToday = day === today;
          return (
            <div className={`tg-day-head${isToday ? ' today' : ''}`} key={day}>
              {onOpenDay ? (
                <button
                  type="button"
                  className="tg-day-btn"
                  onClick={() => onOpenDay(day)}
                  aria-label={`Open ${formatLong(day)}`}
                >
                  <span className="tg-day-name">{weekdayShort(day)}</span>
                  <span className="tg-day-num">{d}</span>
                  {days.length === 1 ? <span className="tg-day-month">{m}/{y}</span> : null}
                </button>
              ) : (
                <div className="tg-day-btn static">
                  <span className="tg-day-name">{weekdayShort(day)}</span>
                  <span className="tg-day-num">{d}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="tg-allday" style={{ gridTemplateColumns }}>
        <span className="tg-allday-label">All day</span>
        {layout.map(({ day, allDayEntries }) => (
          <div className="tg-allday-cell" key={day}>
            {allDayEntries.map((occ) => (
              <button
                key={occ.key}
                type="button"
                className={`tg-allday-entry ${occ.type}${occ.completed ? ' done' : ''}`}
                style={eventStyle(occ)}
                onClick={() => onEditOccurrence(occ)}
                title={occ.title}
              >
                {occ.title}
              </button>
            ))}
            <button
              type="button"
              className="tg-allday-add"
              onClick={() => onNewAllDay(day)}
              aria-label={`Add all-day event on ${formatLong(day)}`}
            >
              <Icon name="plus" size={13} strokeWidth={2.2} />
            </button>
          </div>
        ))}
      </div>

      <div className="tg-scroll" ref={scrollRef}>
        <div className="tg-body" style={{ gridTemplateColumns }}>
          <div className="tg-gutter" aria-hidden="true">
            {HOURS.map((hour) => (
              <span className="tg-hour-label" key={hour} style={{ height: HOUR_HEIGHT }}>
                {formatHourLabel(hour)}
              </span>
            ))}
          </div>
          {layout.map(({ day, timed }) => (
            <div className="tg-col" key={day}>
              <div className="tg-slots">
                {HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    className="tg-slot"
                    style={{ height: HOUR_HEIGHT }}
                    onClick={() => onNewEvent(day, hour)}
                    aria-label={`Add event on ${formatLong(day)} at ${formatHourLabel(hour)}`}
                  />
                ))}
              </div>
              {timed.map(({ occ, startMin, endMin, column, columns }) => {
                const style = eventStyle(occ, {
                  top: `${(startMin / 60) * HOUR_HEIGHT + 1}px`,
                  height: `${Math.max(24, ((endMin - startMin) / 60) * HOUR_HEIGHT - 2)}px`,
                  left: `calc(${(column / columns) * 100}% + 3px)`,
                  width: `calc(${100 / columns}% - 6px)`,
                });
                const dayStart = startOfDayMs(day);
                const timeLabel = formatTimeRange(
                  dayStart + startMin * 60_000,
                  dayStart + endMin * 60_000,
                  false,
                );
                return (
                  <button
                    key={occ.key}
                    type="button"
                    className={`tg-event ${occ.type}${occ.completed ? ' done' : ''}`}
                    style={style}
                    onClick={() => onEditOccurrence(occ)}
                    title={`${occ.title} (${formatTimeRange(occ.start, occ.end, false)})`}
                  >
                    <span className="tg-event-title">{occ.title}</span>
                    <span className="tg-event-time">{timeLabel}</span>
                  </button>
                );
              })}
              {day === today && nowMinutesInToday !== null ? (
                <div
                  className="tg-now-line"
                  style={{ top: `${(nowMinutesInToday / 60) * HOUR_HEIGHT}px` }}
                  aria-hidden="true"
                >
                  <span className="tg-now-dot" />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
