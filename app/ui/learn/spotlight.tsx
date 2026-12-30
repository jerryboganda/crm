'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Lesson } from '../../../src/learning/catalogue';
import { Icon } from '../icons';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats } from '../session';
import { contentOf, type Stop } from './content';
import { useHost, useRun } from './host';
import { usePick } from './load';

const openTour = 'crm:tour';

/** Opens the real page of a lesson and points at its controls there. */
export function useTour() {
  const router = useRouter();
  const run = useRun();
  return ({ chapter, id }: Pick<Lesson, 'chapter' | 'id'>) =>
    void run(async () => {
      const { real } = await contentOf(chapter, id);
      router.push(real.href);
      window.dispatchEvent(new CustomEvent(openTour, { detail: real.stops }));
    });
}

export function Spotlight() {
  const [stops, setStops] = useState<Stop[]>();
  const [at, setAt] = useState(0);
  useEffect(() => {
    const open = (event: Event) => {
      setAt(0);
      setStops((event as CustomEvent<Stop[]>).detail);
    };
    window.addEventListener(openTour, open);
    return () => window.removeEventListener(openTour, open);
  }, []);
  if (!stops) return null;
  return (
    <Pointer
      key={at}
      stop={stops[at]}
      at={at}
      total={stops.length}
      onNext={() => (at + 1 < stops.length ? setAt(at + 1) : setStops(undefined))}
      onClose={() => setStops(undefined)}
    />
  );
}

const named = 'button, a, summary, label, legend, h1, h2, h3, h4, dt, [role="tab"], .button';
/** Everything that carries this name: a control with that `data-learn`, or one whose own words are those of a key. */
export function carriers(name: string, words: Record<string, unknown>): HTMLElement[] {
  const key = /^\{(\w+)\}$/.exec(name)?.[1];
  if (!key) return [...document.querySelectorAll<HTMLElement>(`[data-learn="${name}"]`)];
  const plain = (text: string) =>
    text
      .replace(/[\u2066-\u2069]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  // A gap in the words, such as a name or a number, may hold anything.
  const parts = plain(String(words[key] ?? '')).split(/\{\w+\}/);
  if (!parts.join('').trim()) return [];
  const exact = new RegExp(
    `^${parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`,
  );
  return [...document.querySelectorAll<HTMLElement>(named)].filter(
    (one) =>
      !one.closest('.spotlight, .lesson-stage, .learn-this') &&
      [one.getAttribute('aria-label') ?? '', one.textContent ?? '', ...pieces(one)].some((text) =>
        exact.test(plain(text)),
      ),
  );
}
/** The words of a label without its box or its hint, and those of a button without its count or its hidden words. */
const pieces = (one: HTMLElement) =>
  [one, ...one.querySelectorAll('span')].flatMap((part) => [
    part === one ? '' : (part.textContent ?? ''),
    ...[...part.childNodes].flatMap((node) =>
      node.nodeType === Node.TEXT_NODE ? [node.textContent ?? ''] : [],
    ),
  ]);

/** The first of them that can be seen. A section that is folded opens, once. */
function targetOf(name: string, words: Record<string, unknown>, opened: { current: boolean }) {
  const all = carriers(name, words);
  const seen = all.find((one) => one.checkVisibility() && one.getClientRects().length > 0);
  if (seen || opened.current) return seen;
  const folded = all.map((one) => one.closest<HTMLDetailsElement>('details:not([open])')).find(Boolean);
  if (folded?.checkVisibility()) {
    opened.current = true;
    folded.open = true;
  }
}

const gap = 14;

/** Never modal: the page stays usable, and pressing the real control goes on to the next stop. */
function Pointer({
  stop,
  at,
  total,
  onNext,
  onClose,
}: {
  stop: Stop;
  at: number;
  total: number;
  onNext: () => void;
  onClose: () => void;
}) {
  const t = useText();
  const pick = usePick();
  const { text } = usePreferences();
  const { count } = useFormats(useHost().timeZone);
  const [found, setFound] = useState(false);
  const ring = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const go = useRef({ onNext, onClose });
  go.current = { onNext, onClose };

  useEffect(() => {
    let frame = 0;
    let before: HTMLElement | undefined;
    let looked = 0;
    const follow = (now = 0) => {
      frame = requestAnimationFrame(follow);
      // Reading every name on the page is work, so while it holds its target it only makes sure of it now and then.
      const holds = before?.isConnected && before.checkVisibility();
      if (holds ? now - looked < 1000 : now - looked < 150 && looked) return place();
      looked = now;
      const target = targetOf(stop.at, text, opened);
      if (target !== before) {
        before = target;
        setFound(!!target);
        target?.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
      place();
    };
    const place = () => {
      const target = before;
      const [light, box] = [ring.current, card.current];
      if (!light || !box) return;
      light.hidden = !target;
      if (!target) return void box.removeAttribute('style');
      const spot = target.getBoundingClientRect();
      const [top, bottom] = [Math.max(spot.top, 4), Math.min(spot.bottom, innerHeight - 4)];
      light.style.transform = `translate(${spot.left - 6}px, ${top - 6}px)`;
      light.style.width = `${spot.width + 12}px`;
      light.style.height = `${Math.max(0, bottom - top) + 12}px`;
      const { offsetWidth: width, offsetHeight: height } = box;
      const below = bottom + gap + height < innerHeight;
      const above = top - gap - height > 0;
      // Where neither side has room, it lies at the foot of the part it is about.
      const y = below ? bottom + gap : above ? top - gap - height : innerHeight - height - gap;
      const from = document.documentElement.dir === 'rtl' ? spot.right - width : spot.left;
      const x = Math.max(gap, Math.min(from, innerWidth - width - gap));
      box.style.cssText = `inset: 0 auto auto 0; transform: translate(${x}px, ${y}px)`;
    };
    follow();
    const press = (event: MouseEvent) => {
      if (before?.contains(event.target as Node)) window.setTimeout(() => go.current.onNext(), 300);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) go.current.onClose();
    };
    document.addEventListener('click', press, true);
    document.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click', press, true);
      document.removeEventListener('keydown', key);
    };
  }, [stop.at, text]);

  return (
    <>
      <div ref={ring} className="spotlight-ring" aria-hidden="true" hidden />
      <div
        ref={card}
        className={`spotlight ${found ? 'is-found' : ''}`}
        role="region"
        aria-label={t.learnTour}
      >
        <p className="small muted">
          {found ? fill(t.learnTourStep, { at: count(at + 1), total: count(total) }) : t.learnTourNotHere}
        </p>
        <p role="status">{pick(found ? stop.say : stop.wait)}</p>
        <div className="row">
          <button className="primary" onClick={onNext}>
            {at + 1 < total ? t.learnNext : t.learnTourEnd}
          </button>
          <button className="icon-button" aria-label={t.close} title={t.close} onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
      </div>
    </>
  );
}
