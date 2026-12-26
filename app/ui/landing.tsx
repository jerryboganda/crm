'use client';

import * as m from 'motion/react-m';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { LegalLinks } from './legal';
import { fill, usePreferences, useText } from './preferences';
import { Rolling, useCountUp } from './rolling';
import { ThemeChoice } from './theme-choice';
import { ThreadLine, ThreadStroke } from './thread-line';
import { Wordmark } from './wordmark';

const price = 4500;
const stages = ['Interested', 'Awaiting payment', 'Paid', 'Fulfilled'] as const;
/** How far the wide line under the opening runs at each of those stages. */
const reached = [0.16, 0.5, 0.67, 1];

export function Landing({ open, contact, pages }: { open: boolean; contact: string | null; pages: boolean }) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const [step, setStep] = useState(0);
  useEffect(() => {
    // Invitations sent before this page existed point here.
    if (location.hash.startsWith('#invite=')) location.replace(`/today${location.hash}`);
  }, []);
  return (
    <div className="landing">
      <header className="landing-bar">
        <Wordmark />
        <nav aria-label={t.landingNav}>
          <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
            {t.language}
          </button>
          <Link className="button quiet" href="/today">
            {t.signIn}
          </Link>
        </nav>
      </header>
      <main>
        <section className="landing-open">
          <div className="landing-say">
            <h1>{t.landingTitle}</h1>
            <p className="lead">{fill(t.landingLead, { name: t.brand })}</p>
            <div className="row">
              {open ? (
                <Link className="button primary" href="/today?join=1">
                  {t.landingCreate}
                </Link>
              ) : (
                contact && (
                  <a className="button primary" href={`mailto:${contact}`}>
                    {t.landingAsk}
                  </a>
                )
              )}
              {!open && !contact && (
                <Link className="button primary" href="/today">
                  {t.signIn}
                </Link>
              )}
            </div>
            {!open && <p className="small muted">{t.landingClosed}</p>}
          </div>
          <Sale step={step} onStep={setStep} />
          <div className="threadline landing-thread">
            <ThreadStroke reached={reached[step]} />
          </div>
        </section>
        <Morning />
        <section className="landing-facts" aria-labelledby="landing-facts">
          <h2 id="landing-facts">{t.landingFacts}</h2>
          <dl>
            <div>
              <dt>{t.factMoney}</dt>
              <dd>{t.factMoneyText}</dd>
            </div>
            <div>
              <dt>{t.factAi}</dt>
              <dd>{t.factAiText}</dd>
            </div>
            <div>
              <dt>{t.factStop}</dt>
              <dd>{t.factStopText}</dd>
            </div>
            <div>
              <dt>{t.factData}</dt>
              <dd>{t.factDataText}</dd>
            </div>
          </dl>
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

/** One sale from question to delivery, played by the visitor with the same line the product draws. */
function Sale({ step, onStep }: { step: number; onStep: (step: number) => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const end = useRef<HTMLLIElement>(null);
  const money = (amount: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: 'GBP' }).format(amount / 100);
  const counted = useCountUp(price, step === 2);
  useEffect(() => {
    // Only the demo scrolls. The page stays where the visitor put it.
    const list = end.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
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
    <section className="sale" aria-label={t.saleTitle}>
      <header>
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
      <ol className="sale-talk" aria-live="polite" tabIndex={0} aria-label={t.saleTalk}>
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
      <button className="primary" onClick={() => onStep((step + 1) % stages.length)}>
        {next}
      </button>
    </section>
  );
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
        <AnimatePresence initial={false}>
          {left.map(({ key, name, why, wait }) => (
            <m.li
              key={key}
              layout="position"
              exit={{ opacity: 0, x: 40 }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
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
