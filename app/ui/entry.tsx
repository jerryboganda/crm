'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useId, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { channelsPage } from './meta-window';
import { fill, usePreferences, useText } from './preferences';
import { ThemeChoice } from './theme-choice';
import { ThreadStroke } from './thread-line';
import { Tick } from './toolbar';
import { Wordmark, type Business } from './wordmark';

export function LanguageSwitch() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const other = locale === 'en' ? 'ar' : 'en';
  return (
    <button type="button" className="quiet" lang={other} onClick={() => setLocale(other)}>
      <Icon name="language" size={20} />
      {t.language}
    </button>
  );
}

/**
 * The frame of every page outside the workspace: whose page it is, the language and the theme, then one thing to do.
 * It works without a session, because a customer or an emailed link has none.
 */
export function EntryFrame({
  business,
  name,
  width = 'single',
  foot,
  className = '',
  style,
  children,
}: {
  business?: Business | null;
  /** In place of the service's own name, for a reader who has only heard of the business. */
  name?: string;
  width?: 'single' | 'grid' | 'read';
  foot?: ReactNode;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { locale } = usePreferences();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return (
    // The language of a customer's page is chosen for that page, so it can differ from the document around it.
    <div className={`entry ${className}`} lang={locale} dir={dir} style={style}>
      <header>
        {name ? (
          <span className="wordmark" dir="auto">
            {name}
          </span>
        ) : (
          <Wordmark business={business} named />
        )}
        <div className="entry-tools">
          <LanguageSwitch />
          <ThemeChoice compact />
        </div>
      </header>
      <main className={`entry-${width}`} dir={dir}>
        {children}
      </main>
      {foot && <footer>{foot}</footer>}
    </div>
  );
}

export type EntryTone = 'brand' | 'good' | 'wait' | 'danger';
const grounds = { brand: '', good: 'is-good', wait: 'is-signal', danger: 'is-danger' };

/** One message that is the whole screen: what happened, and what it means for the reader. */
export function EntryState({
  icon,
  tone = 'brand',
  title,
  live,
  children,
  ...heading
}: Omit<ComponentProps<'h1'>, 'title'> & {
  icon: IconName;
  tone?: EntryTone;
  title: ReactNode;
  /** The message changes while the reader watches. */
  live?: boolean;
}) {
  return (
    <div className="entry-state" role={live ? 'status' : undefined}>
      {tone === 'good' ? (
        <Tick size={48} />
      ) : (
        <span className={`sign ${grounds[tone]}`} aria-hidden="true">
          <Icon name={icon} />
        </span>
      )}
      <h1 {...heading}>{title}</h1>
      {children}
    </div>
  );
}

/** A line of news inside a form or a page, with its drawing. */
export function EntryNote({
  icon,
  tone = 'brand',
  children,
}: {
  icon: IconName;
  tone?: EntryTone;
  children: ReactNode;
}) {
  return (
    <div className={`entry-note is-${tone}`}>
      <Icon name={icon} size={20} />
      <div>{children}</div>
    </div>
  );
}

/** `Save` for a page without a session, which has no shared count of its work. */
export function Work({
  working,
  className = 'primary',
  children,
  ...rest
}: ComponentProps<'button'> & { working: boolean }) {
  return (
    <button
      {...rest}
      className={`${className} save ${working ? 'is-working' : ''}`}
      disabled={working || rest.disabled}
    >
      <span>{children}</span>
    </button>
  );
}

const passwordLength = 12;

/**
 * A password with a button that shows it. The button stands beside the label and not in it, so the name of the field
 * stays the name of the field alone.
 */
export function SecretField({
  label,
  rule,
  aside,
  ...input
}: ComponentProps<'input'> & {
  label: string;
  /** What the password has to be. A line fills up to it while the person types. */
  rule?: string;
  aside?: ReactNode;
}) {
  const t = useText();
  const id = useId();
  const [shown, setShown] = useState(false);
  const [typed, setTyped] = useState(0);
  const long = typed >= passwordLength;
  return (
    <div className="secret">
      <label htmlFor={id}>{label}</label>
      <div className="secret-box">
        <input
          {...input}
          id={id}
          type={shown ? 'text' : 'password'}
          dir="ltr"
          autoCapitalize="off"
          spellCheck={false}
          required
          aria-describedby={rule && `${id}-rule`}
          onChange={(event) => setTyped(event.target.value.length)}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={t.showTyping}
          title={t.showTyping}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          <Icon name="eye" size={20} />
        </button>
      </div>
      {aside}
      {rule && (
        <>
          <span className="secret-length" data-long={long || undefined} aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.min(1, typed / passwordLength)})` }} />
          </span>
          <p id={`${id}-rule`} className={`small secret-rule ${long ? 'is-met' : ''}`}>
            {long && <Icon name="check" size={16} />}
            {rule}
          </p>
        </>
      )}
    </div>
  );
}

/** The address of whoever is signed in. An invitation works for one address only, so the person has to see which. */
export function useSignedInAs() {
  const [email, setEmail] = useState('');
  useEffect(() => {
    let here = true;
    fetch('/api/auth/get-session', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((answer) => here && setEmail(answer?.user?.email ?? ''))
      // The line only helps. Without it the page still does its work.
      .catch(() => {});
    return () => {
      here = false;
    };
  }, []);
  return email;
}

export function SignedInAs() {
  const t = useText();
  const email = useSignedInAs();
  if (!email) return null;
  return (
    <p className="small muted entry-who">
      <Icon name="user" size={16} />
      <span>{fill(t.signedInAs, { email })}</span>
    </p>
  );
}

/**
 * Where a person stands in a few steps, on the product's own line. A whole number is the step under way. A half says
 * that this step is done and the next one waits on somebody else.
 */
export function StepLine({ steps, at }: { steps: string[]; at: number }) {
  const t = useText();
  const last = steps.length - 1;
  return (
    <div className={`threadline step-line has-${steps.length}`}>
      <ThreadStroke reached={at / last} />
      <ol>
        {steps.map((step, index) => {
          const done = index < at || at === last;
          return (
            <li
              key={step}
              className={done ? 'is-done' : undefined}
              aria-current={index === at ? 'step' : undefined}
            >
              <span>{step}</span>
              <span className="sr-only"> {done ? t.threadDone : t.threadOpen}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** What both pages that open a window of Meta have in common: the way back, where one stands, and what went wrong. */
export function ConnectFrame({
  title,
  icon,
  steps,
  at,
  stopped,
  problem,
  waiting,
  busy,
  children,
}: {
  title: string;
  icon: IconName;
  steps: string[];
  at: number;
  /** The page cannot go on. `blocked` is worth another try, `closed` is not. */
  stopped?: 'closed' | 'blocked';
  problem?: string;
  waiting?: string;
  /** Leaving now would lose what is on its way. */
  busy?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  return (
    <EntryFrame>
      <section className="panel stack connect">
        {!busy && stopped !== 'closed' && (
          // A full load, so Meta's script never stays beside customer data.
          <a className="back-link" href={channelsPage}>
            <Icon name="back" size={20} />
            {t.waBack}
          </a>
        )}
        <EntryState
          icon={stopped === 'closed' ? 'lock' : stopped ? 'plug' : icon}
          tone={stopped === 'closed' ? 'wait' : stopped ? 'danger' : 'brand'}
          title={title}
        />
        {!stopped && <StepLine steps={steps} at={at} />}
        <div role="alert">
          {problem && (
            <EntryNote icon="alert" tone={stopped === 'closed' ? 'wait' : 'danger'}>
              {problem}
            </EntryNote>
          )}
        </div>
        {children}
        <div role="status" className={waiting ? 'entry-note is-wait' : 'sr-only'}>
          {waiting && <Icon name="open" size={20} />}
          {waiting && <p>{waiting}</p>}
        </div>
        {stopped === 'blocked' && (
          <button className="primary wide" onClick={() => window.location.reload()}>
            {t.retry}
          </button>
        )}
        {stopped === 'closed' && (
          <a className="button primary wide" href={channelsPage}>
            {t.waBack}
          </a>
        )}
      </section>
    </EntryFrame>
  );
}

/** The address that led nowhere, because a typing mistake is only found by somebody who can see it. */
export function AskedAddress() {
  return (
    <p className="muted small breaks">
      <bdi dir="ltr">{usePathname()}</bdi>
    </p>
  );
}
