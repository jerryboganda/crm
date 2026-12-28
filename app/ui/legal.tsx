'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { PagesDetails } from '../../src/pages-fields';
import type { en } from '../language';
import { legalText, type LegalBody, type LegalKind } from '../legal-text';
import { EntryFrame, EntryState, StepLine, Work } from './entry';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';

const pages: Record<LegalKind, { path: string; title: keyof typeof en }> = {
  privacy: { path: '/privacy', title: 'privacyTitle' },
  terms: { path: '/terms', title: 'termsTitle' },
  deletion: { path: '/data-deletion', title: 'deletionTitle' },
};

function useDay() {
  const { locale } = usePreferences();
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  return (at: string) => format.format(new Date(at));
}

export function LegalLinks({ now }: { now?: LegalKind }) {
  const t = useText();
  return (
    <nav className="legal-links" aria-label={t.legalNav}>
      {Object.entries(pages).map(([kind, { path, title }]) => (
        // A client's own address sends these on to the main one, which only a full page load can follow.
        <a key={kind} href={path} aria-current={kind === now ? 'page' : undefined}>
          {t[title]}
        </a>
      ))}
    </nav>
  );
}

function Words({ body, email }: { body: LegalBody; email: string }) {
  if (Array.isArray(body))
    return (
      <ul>
        {body.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    );
  if (typeof body === 'object')
    return (
      <p>
        <a href={body.to}>{body.text}</a>
      </p>
    );
  const [before, ...after] = email ? body.split(email) : [body];
  return (
    <p>
      {before}
      {after.map((text, index) => (
        <span key={index}>
          <a href={`mailto:${email}`} dir="ltr">
            {email}
          </a>
          {text}
        </span>
      ))}
    </p>
  );
}

/** By number and not by title, so a link still works for a reader of the other language. */
const partId = (part: number) => `part-${part + 1}`;

/** The words of one page. The console shows the same ones before anyone else can read them. */
export function LegalWords({
  kind,
  details,
  level: Heading = 'h2',
  linked = false,
}: {
  kind: LegalKind;
  details: PagesDetails;
  level?: 'h2' | 'h4';
  /** Gives each part an address of its own. The console shows several pages at once, so there it stays off. */
  linked?: boolean;
}) {
  const { locale, look } = usePreferences();
  return legalText(kind, locale, details, look.names).map(({ title, body }, part) => (
    <section key={title} id={linked ? partId(part) : undefined}>
      <Heading>{title}</Heading>
      {body.map((part, index) => (
        <Words key={index} body={part} email={details.email} />
      ))}
    </section>
  ));
}

/** The parts of a long page, with the one being read marked. */
function Contents({ parts }: { parts: { id: string; title: string }[] }) {
  const t = useText();
  const [now, setNow] = useState(parts[0].id);
  const count = parts.length;
  useEffect(() => {
    // A part is the one being read while it crosses a line a quarter down the screen.
    const sight = new IntersectionObserver(
      (seen) => {
        const here = seen.find(({ isIntersecting }) => isIntersecting);
        if (here) setNow(here.target.id);
      },
      { rootMargin: '-25% 0px -74% 0px' },
    );
    for (let part = 0; part < count; part++) {
      const section = document.getElementById(partId(part));
      if (section) sight.observe(section);
    }
    return () => sight.disconnect();
  }, [count]);
  return (
    <nav className="legal-parts" aria-label={t.onThisPage}>
      <strong>{t.onThisPage}</strong>
      <ol>
        {parts.map(({ id, title }) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={id === now ? 'true' : undefined}>
              {title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A notice with holes in it would mislead, so visitors read that there is none yet. */
export function LegalAbsent() {
  const t = useText();
  return (
    <EntryFrame>
      <section className="panel stack">
        <EntryState icon="file" title={t.pagesAbsent}>
          <p>{t.pagesAbsentHelp}</p>
        </EntryState>
        <a className="button quiet" href="/">
          {t.goHome}
        </a>
      </section>
    </EntryFrame>
  );
}

export function LegalPage({
  kind,
  pages: { details, changed_at },
}: {
  kind: LegalKind;
  pages: { details: PagesDetails; changed_at: string };
}) {
  const t = useText();
  const day = useDay();
  const { locale, look } = usePreferences();
  const parts = legalText(kind, locale, details, look.names).map(({ title }, part) => ({
    id: partId(part),
    title,
  }));
  if (kind === 'deletion') parts.push({ id: partId(parts.length), title: t.deletionCheck });
  return (
    <EntryFrame className="legal" width="read" foot={<LegalLinks now={kind} />}>
      <article>
        <h1>{t[pages[kind].title]}</h1>
        <p className="muted">{fill(t.legalChanged, { date: day(changed_at) })}</p>
        <LegalWords kind={kind} details={details} linked />
        {kind === 'deletion' && (
          <section className="panel" id={parts.at(-1)!.id}>
            <h2>{t.deletionCheck}</h2>
            <Lookup />
          </section>
        )}
      </article>
      <Contents parts={parts} />
    </EntryFrame>
  );
}

function Lookup() {
  const t = useText();
  return (
    <form className="stack" action="/data-deletion">
      <label>
        {t.deletionCode}
        <span className="search">
          <Icon name="search" size={20} />
          <input
            name="code"
            dir="ltr"
            required
            minLength={20}
            maxLength={20}
            pattern="[0-9a-fA-F]{20}"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </span>
        <span className="hint">{t.deletionCodeHint}</span>
      </label>
      <div>
        <button className="primary">{t.deletionLook}</button>
      </div>
    </form>
  );
}

export function DeletionUnknown() {
  const t = useText();
  return (
    <EntryFrame>
      <section className="panel stack">
        <EntryState icon="search" tone="wait" title={t.requestUnknown}>
          <p>{t.requestUnknownHelp}</p>
        </EntryState>
        <Lookup />
      </section>
    </EntryFrame>
  );
}

/** What has happened to one request, and why the chats are not part of it. */
export function DeletionStatus({
  code,
  state,
  email,
}: {
  code: string;
  state: { received: string; done: string | null; held: boolean } | null;
  email: string | null;
}) {
  const t = useText();
  const day = useDay();
  const router = useRouter();
  const [looking, look] = useTransition();
  if (!state)
    return (
      <EntryFrame>
        <section className="panel">
          <EntryState icon="clock" tone="wait" title={t.tooMany} />
        </section>
      </EntryFrame>
    );
  const { received, done, held } = state;
  const { title, help, icon, tone } = !held
    ? ({ title: t.requestNothing, help: t.requestNothingHelp, icon: 'info', tone: 'brand' } as const)
    : done
      ? ({ title: t.requestDone, help: t.requestDoneHelp, icon: 'check', tone: 'good' } as const)
      : ({ title: t.requestWaiting, help: t.requestWaitingHelp, icon: 'clock', tone: 'wait' } as const);
  return (
    <EntryFrame>
      <section className="panel stack">
        <EntryState icon={icon} tone={tone} title={title} live>
          <p>{fill(help, { date: day(received), done: done ? day(done) : '' })}</p>
        </EntryState>
        {held && <StepLine steps={[t.requestReceived, t.requestDeleted]} at={done ? 1 : 0.5} />}
        <dl className="facts">
          <dt>{t.deletionCode}</dt>
          <dd>
            <code dir="ltr">{code}</code>
          </dd>
        </dl>
        {held && !done && (
          // Asked for by hand, because this address counts how often it is opened.
          <Work
            type="button"
            className="quiet"
            working={looking}
            onClick={() => look(() => router.refresh())}
          >
            {t.holdCheck}
          </Work>
        )}
        <div className="entry-more">
          <h2>{t.requestStays}</h2>
          <p>{t.requestStaysChats}</p>
          {held && <p>{t.requestStaysBackups}</p>}
          {email && (
            <p>
              {t.requestContact}{' '}
              <a href={`mailto:${email}`} dir="ltr">
                {email}
              </a>
            </p>
          )}
        </div>
      </section>
    </EntryFrame>
  );
}
