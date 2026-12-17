import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

interface Props {
  icon: IconName;
  title: string;
  text: string;
  action?: ReactNode;
  tone?: 'coral' | 'sage';
}

export function EmptyState({ icon, title, text, action, tone = 'coral' }: Props) {
  return (
    <div className="empty">
      <span className={`empty-icon tone-${tone}`}>
        <Icon name={icon} size={24} strokeWidth={1.7} />
      </span>
      <h3 className="empty-title">{title}</h3>
      <p className="empty-text">{text}</p>
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}
