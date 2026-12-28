'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { fill } from './preferences';
import { Icon, type IconName } from './icons';
import { useText } from './preferences';

/** A search box that says in full what it finds, first to a screen reader and on focus to everyone. */
export function SearchBox({
  label,
  placeholder,
  value,
  onChange,
  inputRef,
}: {
  label: string;
  /** The short form that fits in the box. */
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [here, setHere] = useState(false);
  return (
    <div className="search-box">
      <label className="search">
        <Icon name="search" size={20} />
        <span className="sr-only">{label}</span>
        <input
          ref={inputRef}
          type="search"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          // It finds while somebody types. Inside a form, Enter would send the form.
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
          }}
          onFocus={() => setHere(true)}
          onBlur={() => setHere(false)}
        />
      </label>
      {here && !value && placeholder && placeholder !== label && (
        <p className="small muted" aria-hidden="true">
          {label}
        </p>
      )}
    </div>
  );
}

/** The filters in force, each with its own way out. Without them a filtered figure looks like the whole business. */
export function FilterChips({
  items,
  children,
}: {
  items: { id: string; name: string; onRemove: () => void }[];
  /** The button that clears them all. */
  children?: ReactNode;
}) {
  const t = useText();
  if (!items.length) return null;
  return (
    <div className="filter-chips">
      <AnimatePresence initial={false} mode="popLayout">
        {items.map(({ id, name, onRemove }) => (
          <m.button
            key={id}
            type="button"
            className="filter-chip"
            aria-label={fill(t.filterRemove, { name })}
            onClick={onRemove}
            layout="position"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.14 }}
          >
            <bdi>{name}</bdi>
            <Icon name="close" size={16} />
          </m.button>
        ))}
      </AnimatePresence>
      {children}
    </div>
  );
}

/** Two to four choices of which one holds. A single marker slides to it. */
export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
  fitted = true,
}: {
  label: string;
  value: Value | undefined;
  options: { value: Value; label: string; icon?: IconName; count?: number }[];
  onChange: (value: Value) => void;
  /** As wide as its words. Otherwise it fills the line. */
  fitted?: boolean;
}) {
  return (
    <div className={`switch ${fitted ? 'is-fitted' : ''}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.icon && <Icon name={option.icon} size={18} />}
          {option.label}
          {option.count !== undefined && (
            <span className="count" aria-hidden="true">
              {option.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

const toneIcons = { good: 'check', wait: 'clock', bad: 'alert', off: 'minus' } as const;

/** A state in words with its drawing. The colour never says it alone. */
export function State({
  tone = 'off',
  icon,
  children,
}: {
  tone?: keyof typeof toneIcons;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <span className={`state is-${tone}`}>
      <Icon name={icon ?? toneIcons[tone]} size={16} />
      <span>{children}</span>
    </span>
  );
}

/** How much of a limit is used. The numbers stand beside it in words. */
export function Meter({ used, limit, label }: { used: number; limit: number; label: string }) {
  const share = limit > 0 ? Math.min(1, used / limit) : used > 0 ? 1 : 0;
  return (
    <div
      className={`meter ${share >= 1 ? 'is-full' : share >= 0.8 ? 'is-near' : ''}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
    >
      <i style={{ transform: `translateX(calc(${share - 1} * var(--on-axis) * 100%))` }} />
    </div>
  );
}

/** A share of a whole, drawn beside the figure that says it. */
export function ShareBar({ share, good }: { share: number; good?: boolean }) {
  return (
    <span className={`share ${good ? 'is-good' : ''}`} aria-hidden="true">
      <i style={{ '--share': Math.max(0, Math.min(1, share)) } as CSSProperties} />
    </span>
  );
}

/** A tick that draws itself, for one moment that went well. */
export function Tick({ size = 48 }: { size?: number }) {
  return (
    <span className="tick" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M5.5 12.6 10 17 18.5 7.6" pathLength="1" />
      </svg>
    </span>
  );
}
