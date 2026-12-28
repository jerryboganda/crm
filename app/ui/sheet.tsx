'use client';

import { animate, useMotionValue, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Icon, type IconName } from './icons';
import { useText } from './preferences';

const subscribe = (query: string) => (changed: () => void) => {
  const media = matchMedia(query);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};
export const useMedia = (query: string) =>
  useSyncExternalStore(
    subscribe(query),
    () => matchMedia(query).matches,
    () => false,
  );

const settle = { type: 'spring', duration: 0.24, bounce: 0.1 } as const;

/**
 * Side drawer on a tablet, bottom sheet on a phone. On a phone the opening button can also be dragged up
 * and the sheet pushed down, but every movement has a plain button that does the same.
 */
export function Sheet({
  label,
  icon,
  fresh,
  children,
}: {
  label: string;
  icon?: IconName;
  /** What is in it starts anew each time it opens. Otherwise a form keeps what was typed. */
  fresh?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const t = useText();
  const phone = useMedia('(max-width: 719px)');
  const still = useReducedMotion();
  const box = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [filled, setFilled] = useState(!fresh);
  const dragged = useRef(false);
  const offset = useMotionValue(0);
  const axis = phone ? 'y' : 'x';
  const away = () => {
    const element = box.current;
    if (!element) return 0;
    if (phone) return element.offsetHeight;
    return getComputedStyle(element).direction === 'rtl' ? -element.offsetWidth : element.offsetWidth;
  };
  const move = (to: number) => animate(offset, to, still ? { duration: 0 } : settle);

  // A person dragging sees the sheet before it becomes modal, so their finger never loses the button.
  const reveal = () => {
    if (box.current?.open) return;
    // How far it has to travel depends on what is in it.
    if (fresh) flushSync(() => setFilled(true));
    box.current?.show();
    offset.set(away());
  };
  const finish = () => {
    const element = box.current;
    if (!element) return;
    if (!element.matches(':modal')) {
      element.close();
      element.showModal();
    }
    setOpen(true);
    void move(0);
  };
  const close = () => {
    setOpen(false);
    void move(away()).then(() => {
      box.current?.close();
      if (fresh) setFilled(false);
      trigger.current?.focus();
    });
  };

  useEffect(() => {
    offset.set(0);
  }, [axis, offset]);

  return (
    <>
      <m.button
        ref={trigger}
        type="button"
        className="quiet sheet-open"
        title={icon && label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (dragged.current) return;
          reveal();
          finish();
        }}
        onPanStart={() => {
          if (!phone) return;
          dragged.current = true;
          reveal();
        }}
        onPan={(_, info) => {
          if (phone) offset.set(Math.max(0, away() + info.offset.y));
        }}
        onPanEnd={(_, info) => {
          if (!phone) return;
          if (info.offset.y < -60 || info.velocity.y < -400) finish();
          else close();
          // The click that ends a drag arrives after this handler.
          window.setTimeout(() => (dragged.current = false), 0);
        }}
      >
        {icon && <Icon name={icon} size={20} />}
        <span>{label}</span>
      </m.button>
      <m.dialog
        ref={box}
        className="sheet"
        aria-label={label}
        style={{ [axis]: offset }}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="sheet-body">
          <m.div
            className="sheet-grip"
            onPan={(_, info) => {
              if (phone) offset.set(Math.max(0, info.offset.y));
            }}
            onPanEnd={(_, info) => {
              if (!phone) return;
              if (info.offset.y > 90 || info.velocity.y > 500) close();
              else void move(0);
            }}
          >
            <h2>{label}</h2>
            <button type="button" className="text" onClick={close}>
              {t.close}
            </button>
          </m.div>
          {filled && children(close)}
        </div>
      </m.dialog>
    </>
  );
}
