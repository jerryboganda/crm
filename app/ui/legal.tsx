'use client';

import type { ReactNode } from 'react';
import type { PagesDetails } from '../../src/pages-fields';
import type { en } from '../language';
import { legalText, type LegalBody, type LegalKind } from '../legal-text';
import { fill, usePreferences, useText } from './preferences';
import { Wordmark } from './wordmark';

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

export function LanguageSwitch() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const other = locale === 'en' ? 'ar' : 'en';
  return (
    <button className="quiet" lang={other} onClick={() => setLocale(other)}>
      {t.language}
    </button>
  );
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

function Frame({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="entry legal">
      <header>
        <Wordmark />
        <LanguageSwitch />
      </header>
      <main className="stack">{children}</main>
      {foot && <footer>{foot}</footer>}
    </div>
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

/** The words of one page. The console shows the same ones before anyone else can read them. */
export function LegalWords({
  kind,
  details,
  level: Heading = 'h2',
}: {
  kind: LegalKind;
  details: PagesDetails;
  level?: 'h2' | 'h4';
}) {
  const { locale, look } = usePreferences();
  return legalText(kind, locale, details, look.names).map(({ title, body }) => (
    <section key={title}>
      <Heading>{title}</Heading>
      {body.map((part, index) => (
        <Words key={index} body={part} email={details.email} />
      ))}
    </section>
  ));
}

/** A notice with holes in it would mislead, so visitors read that there is none yet. */
export function LegalAbsent() {
  const t = useText();
  return (
    <Frame>
      <h1>{t.pagesAbsent}</h1>
      <p>{t.pagesAbsentHelp}</p>
      <p>
        <a className="button quiet" href="/">
          {t.goHome}
        </a>
      </p>
    </Frame>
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
  return (
    <Frame foot={<LegalLinks now={kind} />}>
      <h1>{t[pages[kind].title]}</h1>
      <p className="muted">{fill(t.legalChanged, { date: day(changed_at) })}</p>
      <LegalWords kind={kind} details={details} />
      {kind === 'deletion' && (
        <section>
          <h2>{t.deletionCheck}</h2>
          <Lookup />
        </section>
      )}
    </Frame>
  );
}

function Lookup() {
  const t = useText();
  return (
    <form className="stack" action="/data-deletion">
      <label>
        {t.deletionCode}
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
    <Frame>
      <h1>{t.requestUnknown}</h1>
      <p>{t.requestUnknownHelp}</p>
      <Lookup />
    </Frame>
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
  if (!state)
    return (
      <Frame>
        <h1>{t.tooMany}</h1>
      </Frame>
    );
  const { received, done, held } = state;
  const [title, help] = !held
    ? [t.requestNothing, t.requestNothingHelp]
    : done
      ? [t.requestDone, t.requestDoneHelp]
      : [t.requestWaiting, t.requestWaitingHelp];
  return (
    <Frame>
      <h1>{title}</h1>
      <p>{fill(help, { date: day(received), done: done ? day(done) : '' })}</p>
      <dl className="facts">
        <dt>{t.deletionCode}</dt>
        <dd>
          <code dir="ltr">{code}</code>
        </dd>
      </dl>
      <section>
        <h2>{t.requestStays}</h2>
        <p>{t.requestStaysChats}</p>
        {held && <p>{t.requestStaysBackups}</p>}
      </section>
      {email && (
        <p>
          {t.requestContact}{' '}
          <a href={`mailto:${email}`} dir="ltr">
            {email}
          </a>
        </p>
      )}
    </Frame>
  );
}
