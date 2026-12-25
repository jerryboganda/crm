'use client';

import { useCallback, useEffect, useState } from 'react';
import { type Both, missingFrom, type Missing, type PagesDetails } from '../../src/pages-fields';
import type { OperatorPages as View } from '../../src/service-pages';
import type { en } from '../language';
import type { LegalKind } from '../legal-text';
import { CopyButton } from './copy-field';
import { LegalWords } from './legal';
import { ConsoleFrame } from './operator';
import { fill, useText } from './preferences';
import { useFormats, useSession } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Pair = {
  [Name in keyof PagesDetails]: PagesDetails[Name] extends Both ? Name : never;
}[keyof PagesDetails];

const pairs: { name: Pair; label: Label; hint?: Label; most: number; rows?: number }[] = [
  { name: 'company', label: 'pagesCompany', most: 200 },
  { name: 'address', label: 'pagesAddress', most: 300 },
  { name: 'law', label: 'pagesLaw', hint: 'pagesLawHint', most: 200 },
  { name: 'hosting', label: 'pagesHosting', hint: 'pagesHostingHint', most: 300 },
  { name: 'suppliers', label: 'pagesSuppliers', hint: 'pagesSuppliersHint', most: 2000, rows: 4 },
  { name: 'privacyExtra', label: 'pagesPrivacyExtra', hint: 'pagesPrivacyExtraHint', most: 5000, rows: 4 },
  { name: 'termsExtra', label: 'pagesTermsExtra', hint: 'pagesTermsExtraHint', most: 5000, rows: 4 },
];
const previews: [LegalKind, Label][] = [
  ['privacy', 'privacyTitle'],
  ['terms', 'termsTitle'],
  ['deletion', 'deletionTitle'],
];

export function OperatorPages() {
  const t = useText();
  const { notify, run, post } = useSession();
  const [seen, setSeen] = useState<View>();
  const [failed, setFailed] = useState<'operatorDenied' | 'pagesError'>();
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/operator/pages', { cache: 'no-store' });
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'pagesError');
      setSeen(await response.json());
      setFailed(undefined);
    } catch {
      setFailed('pagesError');
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <ConsoleFrame title={t.pagesTitle} back>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'pagesError' && (
            <button className="quiet" onClick={() => void load()}>
              {t.retry}
            </button>
          )}
        </div>
      )}
      {!seen && !failed && <ThreadLoader label={t.loading} />}
      {seen && failed !== 'operatorDenied' && (
        <>
          <p className="muted">{t.pagesHelp}</p>
          <Facts
            view={seen}
            save={(details, show) =>
              void run(async () => {
                setSeen(await post('/api/operator/pages', { action: 'save', details, show }));
                notify('saved');
              })
            }
          />
          <Addresses addresses={seen.addresses} />
          <Requests requests={seen.requests} />
        </>
      )}
    </ConsoleFrame>
  );
}

function Facts({ view, save }: { view: View; save: (details: PagesDetails, show: boolean) => void }) {
  const t = useText();
  const { busy } = useSession();
  const [draft, setDraft] = useState(view.details);
  const change = (part: Partial<PagesDetails>) => setDraft((now) => ({ ...now, ...part }));
  const missing = missingFrom(draft);
  const languages = { en: t.english, ar: t.arabic };
  const nameOf = (key: Missing) => {
    if (key === 'email') return t.pagesEmail;
    if (key === 'backupDays') return t.pagesBackup;
    const [name, language] = key.split('.') as [Pair, 'en' | 'ar'];
    return `${t[pairs.find((pair) => pair.name === name)!.label]} (${languages[language]})`;
  };
  return (
    <>
      <section className="section">
        <h2>{t.pagesFacts}</h2>
        <p className={view.shown ? 'channel-good' : 'muted'} role="status">
          {view.shown ? t.pagesShown : t.pagesHidden}
        </p>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            save(draft, view.shown || (event.nativeEvent as SubmitEvent).submitter?.id === 'pages-show');
          }}
        >
          {pairs.map(({ name, label, hint, most, rows }) => (
            <fieldset key={name} className="stack tight pages-fact">
              <legend>{t[label]}</legend>
              {hint && (
                <p className="hint" id={`${name}-hint`}>
                  {t[hint]}
                </p>
              )}
              <div className="fields">
                {(['en', 'ar'] as const).map((language) => {
                  const field = {
                    value: draft[name][language],
                    maxLength: most,
                    lang: language,
                    dir: language === 'ar' ? 'rtl' : 'ltr',
                    'aria-describedby': hint && `${name}-hint`,
                    onChange: ({ target }: { target: { value: string } }) =>
                      setDraft((now) => ({ ...now, [name]: { ...now[name], [language]: target.value } })),
                  };
                  return (
                    <label key={language}>
                      {languages[language]}
                      {rows ? <textarea rows={rows} {...field} /> : <input {...field} />}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="fields">
            <label>
              {t.pagesEmail}
              <input
                type="email"
                dir="ltr"
                maxLength={254}
                autoComplete="off"
                value={draft.email}
                onChange={(event) => change({ email: event.target.value })}
              />
            </label>
            <label>
              {t.pagesBackup}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={draft.backupDays ?? ''}
                onChange={(event) =>
                  change({ backupDays: event.target.value ? Number(event.target.value) : null })
                }
              />
            </label>
          </div>
          <label>
            {t.pagesOfficer}
            <input
              dir="auto"
              maxLength={300}
              value={draft.officer}
              onChange={(event) => change({ officer: event.target.value })}
            />
            <span className="hint">{t.pagesOfficerHint}</span>
          </label>
          {missing.length > 0 && (
            <div id="pages-missing">
              <p>{t.pagesMissing}</p>
              <ul className="small">
                {missing.map((key) => (
                  <li key={key}>{nameOf(key)}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="row">
            <button
              id="pages-show"
              className="primary"
              disabled={busy || missing.length > 0}
              aria-describedby={missing.length ? 'pages-missing' : undefined}
            >
              {view.shown ? t.pagesSave : t.pagesShow}
            </button>
            {view.shown ? (
              <button className="danger" type="button" disabled={busy} onClick={() => save(draft, false)}>
                {t.pagesHide}
              </button>
            ) : (
              <button className="quiet" disabled={busy}>
                {t.saveDraft}
              </button>
            )}
          </div>
        </form>
      </section>
      <section className="section">
        <h2>{t.pagesPreview}</h2>
        <p className="muted">{t.pagesPreviewHelp}</p>
        {previews.map(([kind, title]) => (
          <details key={kind}>
            <summary>{t[title]}</summary>
            <div className="legal-preview stack">
              <LegalWords kind={kind} details={draft} level="h4" />
            </div>
          </details>
        ))}
      </section>
    </>
  );
}

function Addresses({ addresses }: { addresses: View['addresses'] }) {
  const t = useText();
  const rows: [Label, string | null][] = [
    ['metaAppPrivacy', addresses.privacy],
    ['metaAppTerms', addresses.terms],
    ['metaAppDeletion', addresses.deletionCallback],
    ['metaAppRemoval', addresses.removalCallback],
    ['metaAppWebhook', addresses.webhook],
    ['metaAppPageWebhook', addresses.webhook],
    ['metaAppWebhookToken', addresses.webhookToken],
  ];
  return (
    <section className="section">
      <h2>{t.metaAppTitle}</h2>
      <p className="muted">{t.metaAppHelp}</p>
      {!addresses.webhookToken && <p className="notice warning">{t.metaAppNoSecret}</p>}
      <ul className="lines">
        {rows.map(
          ([label, value]) =>
            value && (
              <li className="line line-wraps" key={label}>
                <span className="stack tight">
                  <strong>{t[label]}</strong>
                  <code dir="ltr">{value}</code>
                </span>
                <CopyButton value={value} name={t[label]} look="quiet" />
              </li>
            ),
        )}
      </ul>
    </section>
  );
}

function Requests({ requests }: { requests: View['requests'] }) {
  const t = useText();
  const { date, count } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.metaAppRequests}</h2>
      {!requests.length && <p className="muted">{t.metaAppNoRequests}</p>}
      <ul className="lines">
        {requests.map(({ code, kind, received_at, held, waiting }) => (
          <li className="line line-wraps" key={code}>
            <span className="stack tight">
              <strong>{kind === 'deletion' ? t.metaAppAskedDeletion : t.metaAppAskedRemoval}</strong>
              <span className="small muted">
                <bdi>{date(received_at)}</bdi>
                {' · '}
                {!held
                  ? t.metaAppNothing
                  : waiting
                    ? fill(t.metaAppWaiting, { count: count(waiting) })
                    : fill(t.metaAppDone, { count: count(held) })}
              </span>
            </span>
            {kind === 'deletion' && (
              <a
                className="line-link"
                href={`/data-deletion/${code}`}
                aria-label={`${t.metaAppStatus}: ${code}`}
              >
                {t.metaAppStatus}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
