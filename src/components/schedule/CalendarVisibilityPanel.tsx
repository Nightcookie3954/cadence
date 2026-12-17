import type { Calendar } from '../../types';
import { Icon } from '../Icons';

interface Props {
  calendars: Calendar[];
  events: { calendarId: string }[];
  onToggle: (calendar: Calendar, visible: boolean) => void;
  onManage: () => void;
  onClose: () => void;
}

export function CalendarVisibilityPanel({
  calendars,
  events,
  onToggle,
  onManage,
  onClose,
}: Props) {
  return (
    <section className="schedule-cals-panel" aria-label="Calendars visibility">
      <div className="schedule-cals-head">
        <h2 className="group-title">Calendars</h2>
        <button type="button" className="icon-btn icon-btn-small" onClick={onClose} aria-label="Close calendars panel">
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="schedule-cals-list">
        {calendars.map((calendar) => {
          const count = events.filter((e) => e.calendarId === calendar.id).length;
          return (
            <label className="schedule-cal-row" key={calendar.id}>
              <input
                type="checkbox"
                checked={calendar.visible}
                onChange={(e) => onToggle(calendar, e.target.checked)}
              />
              <span
                className="calendar-dot"
                style={{ background: calendar.color }}
                aria-hidden="true"
              />
              <span className="schedule-cal-name">{calendar.name || 'Untitled calendar'}</span>
              <span className="schedule-cal-count">{count}</span>
            </label>
          );
        })}
      </div>
      <div className="schedule-cals-foot">
        <button type="button" className="btn btn-soft btn-small" onClick={onManage}>
          <Icon name="sliders" size={15} />
          Manage calendars
        </button>
      </div>
    </section>
  );
}
