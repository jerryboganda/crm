'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { minorOf } from '../by-hand';
import { SecretField } from '../entry';
import { en } from '../../language';
import { usePreferences, useText } from '../preferences';
import { useFormats, useSession } from '../session';

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export type Act = (action: object, done?: (result: any) => void) => Promise<boolean>;

/** One view of the service console, and the one way to change something in it. */
export function useManaged<T>(view: string, query = '') {
  const { run, post, notify } = useSession();
  const [seen, setSeen] = useState<T>();
  const [failed, setFailed] = useState<'operatorDenied' | 'opsLoadError'>();
  const asked = useRef(0);
  const load = useCallback(async () => {
    // An answer to an earlier question, arriving late, never replaces the answer to the one asked last.
    const turn = ++asked.current;
    try {
      const response = await fetch(`/api/operator/management?view=${view}${query}`, { cache: 'no-store' });
      const answer = response.ok ? await response.json() : null;
      if (turn !== asked.current) return;
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'opsLoadError');
      setSeen(answer);
      setFailed(undefined);
    } catch {
      if (turn === asked.current) setFailed('opsLoadError');
    }
  }, [view, query]);
  useEffect(() => void load(), [load]);
  const act: Act = (action, done) =>
    run(async () => {
      const result = await post('/api/operator/management', action);
      notify('saved');
      done?.(result);
      await load();
    });
  return { seen, failed, load, act };
}

/** A password is never left in its field once it was used. */
export function forgetProof(form: HTMLFormElement) {
  for (const name of ['password', 'code']) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement) field.value = '';
  }
}

export const onSend =
  (work: (fields: FormData) => Promise<boolean>) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void work(new FormData(form)).then((done) => done && forgetProof(form));
  };

export const text = (fields: FormData, name: string) => String(fields.get(name) ?? '').trim();
export const whole = (fields: FormData, name: string) => Number(text(fields, name));
export const money = (fields: FormData, name: string, currency: string) =>
  minorOf(text(fields, name) || 0, currency);
export const proofFrom = (fields: FormData) => ({
  password: String(fields.get('password') ?? ''),
  code: text(fields, 'code') || null,
});

/** Who is asking is checked again before anything is widened. */
export function ProofFields({ needsCode }: { needsCode: boolean }) {
  const t = useText();
  return (
    <>
      <SecretField label={t.plPassword} name="password" autoComplete="current-password" maxLength={128} />
      {needsCode && (
        <label>
          {t.plCode}
          <input
            name="code"
            autoComplete="one-time-code"
            dir="ltr"
            inputMode="numeric"
            pattern="\d{6}"
            required
          />
        </label>
      )}
      <p className="small muted">{t.plProofHelp}</p>
    </>
  );
}

/** Words for a code the service sends. A code without words is shown as it is, so nothing is ever hidden. */
export function useWords() {
  const t = useText();
  return (key: string, fallback = key) =>
    Object.hasOwn(en, key) ? (t[key as keyof typeof en] as string) : fallback;
}

export function useDays() {
  const { locale } = usePreferences();
  const formats = useFormats(zone);
  return {
    ...formats,
    /** A calendar day that was agreed, which no time zone moves. */
    day: (value: string) =>
      new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)),
  };
}

/** Facts in pairs: what it is, and what it says. */
export function Facts({ rows }: { rows: (readonly [string, ReactNode] | false | null | undefined)[] }) {
  return (
    <dl className="facts">
      {rows.map(
        (row) =>
          row && (
            <Fragment key={row[0]}>
              <dt>{row[0]}</dt>
              <dd>{row[1]}</dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}

export const Id = ({ children }: { children: ReactNode }) => (
  <bdi dir="ltr" className="id-value">
    {children}
  </bdi>
);
