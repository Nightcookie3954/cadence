import { useMemo } from 'react';
import type { ScheduleOccurrence } from '../../lib/calendarEvents';
import { addDays, pad2 } from '../../lib/dates';

interface Props {
  year: number;
  today: string;
  occurrences: ScheduleOccurrence[];
  onOpenMonth: (monthIndex: number) => void;
  onOpenDay: (dateStr: string) => void;
}

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MAX_DOTS = 3;

export function YearGrid({ year, today, occurrences, onOpenMonth, onOpenDay }: Props) {
  const dotsByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;

    for (const occ of occurrences) {
      const start = occ.startDate < yearStart ? yearStart : occ.startDate;
      const end = occ.endDate > yearEnd ? yearEnd : occ.endDate;
      if (leadDate(start) > leadDate(end)) continue;
      let date = start;
      let guard = 0;
      while (guard < 400) {
        guard += 1;
        if (date > end) break;
        const dots = map.get(date) ?? [];
        if (dots.length < MAX_DOTS && !dots.includes(occ.color)) {
          dots.push(occ.color);
          map.set(date, dots);
        }
        if (date === end) break;
        const next = addDays(date, 1);
        if (next <= date) break;
        date = next;
      }
    }
    return map;
  }, [occurrences, year]);

  return (
    <div className="year-view">
      {Array.from({ length: 12 }, (_, monthIndex) => {
        const monthDate = new Date(year, monthIndex, 1);
        const monthName = monthDate.toLocaleDateString('en-GB', { month: 'long' });
        const pad = (monthDate.getDay() + 6) % 7;
        const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
        const cells: (string | null)[] = [];
        for (let i = 0; i < 42; i++) {
          const dayNum = i - pad + 1;
          cells.push(
            dayNum >= 1 && dayNum <= daysInMonth
              ? `${year}-${pad2(monthIndex + 1)}-${pad2(dayNum)}`
              : null,
          );
        }
        return (
          <section
            className="year-month"
            key={monthIndex}
            onClick={() => onOpenMonth(monthIndex)}
            aria-label={`Open ${monthName} ${year}`}
          >
            <button
              type="button"
              className="year-month-title"
              onClick={(e) => {
                e.stopPropagation();
                onOpenMonth(monthIndex);
              }}
            >
              {monthName}
            </button>
            <div className="year-weekdays" aria-hidden="true">
              {WEEKDAY_INITIALS.map((initial, i) => (
                <span key={i}>{initial}</span>
              ))}
            </div>
            <div className="year-days">
              {cells.map((dateStr, i) => {
                if (!dateStr) return <span className="year-day empty" key={i} />;
                const dayNum = Number(dateStr.slice(8, 10));
                const dots = dotsByDate.get(dateStr) ?? [];
                const isToday = dateStr === today;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    className={`year-day${isToday ? ' today' : ''}${dots.length ? ' has-events' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDay(dateStr);
                    }}
                    aria-label={`Open ${dateStr}${dots.length ? `, ${dots.length} entries` : ''}`}
                  >
                    <span className="year-day-num">{dayNum}</span>
                    {dots.length > 0 ? (
                      <span className="year-dots" aria-hidden="true">
                        {dots.map((color, dotIndex) => (
                          <span
                            key={dotIndex}
                            className="year-dot"
                            style={{ background: color }}
                          />
                        ))}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function leadDate(dateStr: string): number {
  return Number(dateStr.replaceAll('-', ''));
}
