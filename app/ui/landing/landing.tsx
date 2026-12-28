'use client';

import * as m from 'motion/react-m';
import { AnimatePresence, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { initials } from '../frame';
import { Icon } from '../icons';
import { LegalLinks } from '../legal';
import { fill, usePreferences, useText } from '../preferences';
import { Rolling, useCountUp } from '../rolling';
import { ThemeChoice } from '../theme-choice';
import { ThreadLine } from '../thread-line';
import { Wordmark } from '../wordmark';
import { Flip } from './flip';
import { Layers } from './layers';
import { Strands } from './strands';

/** Of the bag in the story, which goes to Giza. */
const price = 245000;
const stages = ['Interested', 'Awaiting payment', 'Paid', 'Fulfilled'] as const;
export function Landing({ open, contact, pages }: { open: boolean; contact: string | null; pages: boolean }) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const [step, setStep] = useState(0);
  useEffect(() => {
    // Invitations sent before this page existed point here.
    if (location.hash.startsWith('#invite=')) location.replace(`/today${location.hash}`);
  }, []);
  const door = open ? (
    <Link className="button primary" href="/today?join=1">
      {t.landingCreate}
    </Link>
  ) : contact ? (
    <a className="button primary" href={`mailto:${contact}`}>
      {t.landingAsk}
    </a>
  ) : (
    <Link className="button primary" href="/today">
      {t.signIn}
    </Link>
  );
  return (
    <div className="landing">
      <header className="landing-bar">
        <Wordmark />
        <nav aria-label={t.landingNav}>
          <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
            <Icon name="language" size={20} />
            {t.language}
          </button>
          <Link className="button quiet" href="/today">
            {t.signIn}
          </Link>
        </nav>
      </header>
      <main>
        <section className="landing-open">
          <Strands pulse={step} />
          <div className="landing-say">
            <Headline key={locale} text={t.landingTitle} />
            <p className="lead">{fill(t.landingLead, { name: t.brand })}</p>
            <div className="row">{door}</div>
            {!open && <p className="small muted">{t.landingClosed}</p>}
            <ul className="landing-channels" aria-label={t.landingChannels}>
              {[t.landingWhatsapp, t.landingTelegram, t.landingEmail, t.landingSite].map((name) => (
                <li key={name}>
                  <span data-strand>{name}</span>
                </li>
              ))}
            </ul>
          </div>
          <Sale step={step} onStep={setStep} />
        </section>
        <Morning />
        <Layers price={price} />
        <Flip price={price} />
        <section className="landing-end" aria-labelledby="landing-end">
          <EndLine />
          <h2 id="landing-end">{t.landingEnd}</h2>
          <p className="lead">{t.landingEndText}</p>
          {door}
        </section>
      </main>
      <footer className="landing-foot">
        <ThemeChoice />
        {pages && <LegalLinks />}
        {contact && (
          <p>
            <a href={`mailto:${contact}`}>{contact}</a>
          </p>
        )}
      </footer>
    </div>
  );
}

/** Each word rises into place, and the last two stand on the line they speak of. */
function Headline({ text }: { text: string }) {
  const words = text.split(' ');
  const word = (one: string, at: number) => (
    <span key={at} className="word">
      <span style={{ animationDelay: `${at * 55}ms` }}>{one}</span>
    </span>
  );
  const join = (part: string[], from: number) =>
    part.flatMap((one, at) => (at ? [' ', word(one, from + at)] : [word(one, from)]));
  return (
    <h1>
      {join(words.slice(0, -2), 0)}{' '}
      <span className="on-line">
        {join(words.slice(-2), words.length - 2)}
        <svg viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
          <path d="M3 14 C 50 4, 90 22, 150 13 S 250 6, 297 12" pathLength="1" />
        </svg>
      </span>
    </h1>
  );
}

/** The line comes in from the side of the page and ties a knot over the last words. */
function EndLine() {
  const mark = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const sight = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), {
      threshold: 0.4,
    });
    if (mark.current) sight.observe(mark.current);
    return () => sight.disconnect();
  }, []);
  return (
    <svg
      ref={mark}
      className="landing-knot"
      data-seen={seen || undefined}
      viewBox="0 0 1200 160"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <path
        pathLength="1"
        d="M-40 96 C 180 40, 340 130, 520 92 C 610 72, 690 20, 640 18 C 590 16, 560 120, 610 134 C 668 150, 700 60, 640 58 C 585 56, 560 104, 680 96 C 860 84, 1020 40, 1240 92"
      />
    </svg>
  );
}

/** One sale from question to delivery, played by the visitor with the same line the product draws. */
function Sale({ step, onStep }: { step: number; onStep: (step: number) => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const end = useRef<HTMLLIElement>(null);
  const money = (amount: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'EGP',
    }).format(amount / 100);
  const counted = useCountUp(price, step === 2);
  const tilt = useTilt();
  useEffect(() => {
    // Only the demo scrolls. The page stays where the visitor put it.
    const list = end.current?.parentElement;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    list?.scrollTo({ top: list.scrollHeight, behavior: still ? 'auto' : 'smooth' });
  }, [step]);
  const lines = [
    { key: 'ask', step: 0, kind: 'incoming', text: t.saleAsk },
    { key: 'answer', step: 1, kind: 'outgoing', text: t.saleAnswer },
    { key: 'offer', step: 1, kind: 'offer', text: '' },
    { key: 'paid', step: 2, kind: 'event', text: t.salePaid },
    { key: 'sent', step: 3, kind: 'event', text: t.saleDelivered },
    { key: 'thanks', step: 3, kind: 'incoming', text: t.saleThanks },
  ].filter((line) => line.step <= step);
  const next = [t.saleSendOffer, t.salePay, t.saleDeliver, t.saleAgain][step];
  return (
    <m.section className="sale" aria-label={t.saleTitle} {...tilt}>
      <header>
        <span className="avatar" aria-hidden="true">
          {initials(t.saleCustomer)}
        </span>
        <div>
          <p className="sale-name">
            <bdi>{t.saleCustomer}</bdi>
          </p>
          <p className="small">{t.saleDemo}</p>
        </div>
        <p className="sale-sum" aria-hidden={step < 2}>
          {step >= 2 && <bdi>{money(counted)}</bdi>}
        </p>
      </header>
      <ThreadLine stage={stages[step]} completion="Fulfilled" />
      <ol className="sale-talk" aria-live="polite" tabIndex={0} aria-label={t.saleTalk} data-strand-end>
        <AnimatePresence initial={false}>
          {lines.map((line, index) => (
            <m.li
              key={line.key}
              ref={index === lines.length - 1 ? end : undefined}
              className={`is-${line.kind}`}
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{
                type: 'spring',
                duration: 0.5,
                bounce: 0.2,
                delay: line.kind === 'offer' ? 0.16 : 0,
              }}
            >
              {line.kind === 'offer' ? (
                <>
                  <span className="sale-item">{t.saleItem}</span>
                  <bdi>{money(price)}</bdi>
                  <span className="small">{t.saleChecked}</span>
                </>
              ) : (
                line.text
              )}
            </m.li>
          ))}
        </AnimatePresence>
      </ol>
      <button className={step === 3 ? 'quiet' : 'primary'} onClick={() => onStep((step + 1) % stages.length)}>
        <Icon name={(['send', 'card', 'box', 'undo'] as const)[step]} size={20} />
        {next}
      </button>
    </m.section>
  );
}

/** The card leans a little towards the pointer, which shows that it can be used. */
function useTilt() {
  const calm = useReducedMotion();
  const [x, y] = [useMotionValue(0), useMotionValue(0)];
  const soft = { stiffness: 160, damping: 18 };
  const rotateY = useSpring(useTransform(x, [-1, 1], [-4, 4]), soft);
  const rotateX = useSpring(useTransform(y, [-1, 1], [3, -3]), soft);
  return {
    style: { rotateX, rotateY, transformPerspective: 1100 },
    onPointerMove(event: PointerEvent) {
      if (calm || event.pointerType === 'touch') return;
      const box = event.currentTarget.getBoundingClientRect();
      x.set(((event.clientX - box.left) / box.width) * 2 - 1);
      y.set(((event.clientY - box.top) / box.height) * 2 - 1);
    },
    onPointerLeave() {
      x.set(0);
      y.set(0);
    },
  };
}

/** The order the product puts people in, and what happens when someone deals with the first. */
function Morning() {
  const t = useText();
  const people = [
    { key: 'a', name: t.morningA, why: t.morningAWhy, wait: t.morningAWait },
    { key: 'b', name: t.morningB, why: t.morningBWhy, wait: t.morningBWait },
    { key: 'c', name: t.morningC, why: t.morningCWhy, wait: t.morningCWait },
    { key: 'd', name: t.morningD, why: t.morningDWhy, wait: t.morningDWait },
  ];
  const { locale } = usePreferences();
  /** An answered person leaves the way a sent message goes. */
  const away = locale === 'ar' ? -120 : 120;
  const [done, setDone] = useState<string[]>([]);
  const left = people.filter(({ key }) => !done.includes(key));
  return (
    <section className="morning" aria-labelledby="morning-title">
      <div className="landing-say">
        <h2 id="morning-title">{t.morningTitle}</h2>
        <p>{t.morningText}</p>
        <p className="morning-count" role="status">
          <Rolling value={left.length} />
          <span>{t.morningLeft}</span>
        </p>
        <button className="quiet" onClick={() => setDone(left.length ? [...done, left[0].key] : [])}>
          {left.length ? t.morningAnswer : t.morningReset}
        </button>
        <p className="small muted">{t.morningDemo}</p>
      </div>
      <ol className="morning-list">
        <AnimatePresence initial={false} mode="popLayout">
          {left.map(({ key, name, why, wait }) => (
            <m.li
              key={key}
              layout="position"
              exit={{ opacity: 0, x: away, rotate: away / 40 }}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', duration: 0.5, bounce: 0.18 }}
            >
              <span className="avatar" aria-hidden="true">
                {initials(name)}
              </span>
              <strong>
                <bdi>{name}</bdi>
              </strong>
              <span className="morning-wait">{wait}</span>
              <span>{why}</span>
            </m.li>
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}
