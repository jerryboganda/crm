'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/**
 * An action that opens its form in place, drawn as the button it is. `primary` is the one main action of a page and
 * turns into a panel. `panel="menu"` hangs under its button once there is room.
 */
export function Fold({
  label,
  icon,
  look = 'quiet',
  name,
  open,
  onToggle,
  panel = 'below',
  className = '',
  children,
}: {
  label: ReactNode;
  icon?: IconName;
  look?: 'quiet' | 'primary' | 'text';
  /** Folds that share a name open one at a time. */
  name?: string;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  panel?: 'below' | 'menu';
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (panel !== 'menu') return;
    const outside = (event: PointerEvent) => {
      if (box.current?.open && !box.current.contains(event.target as Node)) box.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [panel]);
  return (
    <details
      ref={box}
      className={`fold is-${look} ${panel === 'menu' ? 'is-menu' : ''} ${className}`}
      name={name}
      open={open}
      onToggle={(event) => {
        // A fold inside this one tells its parent too.
        if (event.target === event.currentTarget) onToggle?.(event.currentTarget.open);
      }}
      onKeyDown={(event) => {
        if (panel !== 'menu' || event.key !== 'Escape' || !box.current?.open) return;
        event.stopPropagation();
        box.current.open = false;
        box.current.querySelector('summary')?.focus();
      }}
    >
      <summary>
        {icon && <Icon name={icon} size={20} />}
        {icon === 'edit' && <Icon name="close" size={20} />}
        {label}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
