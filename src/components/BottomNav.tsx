import type { TabId } from '../types';
import { Icon, type IconName } from './Icons';

const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'sun' },
  { id: 'focus', label: 'Focus', icon: 'focus' },
  { id: 'deadlines', label: 'Deadlines', icon: 'flag' },
  { id: 'recurring', label: 'Recurring', icon: 'repeat' },
  { id: 'stats', label: 'Stats', icon: 'chart' },
];

interface Props {
  tab: TabId;
  onChange: (tab: TabId) => void;
}

export function BottomNav({ tab, onChange }: Props) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`nav-item${tab === t.id ? ' active' : ''}`}
          aria-current={tab === t.id ? 'page' : undefined}
          onClick={() => onChange(t.id)}
        >
          <Icon name={t.icon} size={21} strokeWidth={tab === t.id ? 2.1 : 1.8} />
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
