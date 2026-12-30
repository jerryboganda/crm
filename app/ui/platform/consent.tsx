'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Role, Scope } from '../../../src/platform/management/lists';
import { ConsoleFrame } from '../console-frame';
import { Skeleton } from '../empty';
import { Icon } from '../icons';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { proofFrom, ProofFields, useWords } from './shared';

type Asked = { program: string; role: Role; scopes: Scope[]; needsCode: boolean; environment: string };

/** The one screen an assistant's own app sends a person to. Nothing is allowed without their password. */
export function Consent() {
  const t = useText();
  const word = useWords();
  const { run, post, busy } = useSession();
  const [asked, setAsked] = useState<Asked>();
  const [bad, setBad] = useState<string>();
  const [query, setQuery] = useState<Record<string, string>>();
  const load = useCallback(async () => {
    const wanted = Object.fromEntries(new URLSearchParams(window.location.search));
    setQuery(wanted);
    try {
      const response = await fetch(
        `/api/operator/management?${new URLSearchParams({ ...wanted, view: 'consent' })}`,
        { cache: 'no-store' },
      );
      const body = await response.json();
      if (response.ok) setAsked(body);
      else setBad(response.status === 404 ? 'operatorDenied' : String(body.error ?? 'invalid'));
    } catch {
      setBad('unavailable');
    }
  }, []);
  useEffect(() => void load(), [load]);
  const answer = (allow: boolean, proof: ReturnType<typeof proofFrom> | null) =>
    run(async () => {
      const { redirect } = await post('/api/operator/management', { action: 'consent', query, allow, proof });
      window.location.assign(redirect);
    });
  return (
    <ConsoleFrame title={t.plConsentTitle} denied={bad === 'operatorDenied'}>
      {!asked && !bad && <Skeleton rows={4} label={t.loading} />}
      {bad && (
        <div className="panel stack" role="alert">
          <p>{t.plConsentBad}</p>
          <p className="small muted">{word(bad)}</p>
        </div>
      )}
      {asked && (
        <section className="panel stack narrow-read" aria-labelledby="asked">
          <PanelHead
            icon="plug"
            title={<span id="asked">{fill(t.plConsentAsks, { name: asked.program })}</span>}
          />
          <p className="small muted">
            {word(`plRole_${asked.role}`)} · {word(`plEnv_${asked.environment}`)}
          </p>
          <p>{t.plConsentMay}</p>
          <ul className="tags">
            {asked.scopes.map((scope) => (
              <li key={scope}>{word(`plScope_${scope.replace('.', '_')}`)}</li>
            ))}
          </ul>
          <p className="icon-notice notice">
            <Icon name="shield" size={20} />
            <span>{t.plConsentNever}</span>
          </p>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void answer(true, proofFrom(new FormData(event.currentTarget)));
            }}
          >
            <ProofFields needsCode={asked.needsCode} />
            <div className="row">
              <Save>{t.plAllow}</Save>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void answer(false, null)}
              >
                {t.plRefuse}
              </button>
            </div>
          </form>
        </section>
      )}
    </ConsoleFrame>
  );
}
