import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/** The first line of a panel on the pages of systems and the console: a drawing, the name, and how it stands. */
export function PanelHead({
  icon,
  title,
  tone = '',
  level: Heading = 'h2',
  children,
}: {
  icon: IconName;
  title: ReactNode;
  tone?: '' | 'signal' | 'good' | 'danger';
  level?: 'h2' | 'h3';
  children?: ReactNode;
}) {
  return (
    <div className="panel-head">
      <div className="panel-name">
        <span className={`sign ${tone && `is-${tone}`}`} aria-hidden="true">
          <Icon name={icon} />
        </span>
        <Heading>{title}</Heading>
      </div>
      {children}
    </div>
  );
}
