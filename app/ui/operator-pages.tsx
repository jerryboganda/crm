'use client';

import { useCallback, useEffect, useState } from 'react';
import { blankPages, type Both, missingFrom, type Missing, type PagesDetails } from '../../src/pages-fields';
import type { OperatorPages as View } from '../../src/service-pages';
import type { en } from '../language';
import type { LegalKind } from '../legal-text';
import { ConsoleFrame } from './console-frame';
import { CopyButton } from './copy-field';
import { Empty, Skeleton } from './empty';
import { Icon } from './icons';
import { LegalWords } from './legal';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useSession } from './session';
import { Meter, State } from './toolbar';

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
const all = missingFrom(blankPages).length;
const company = ['company', 'address', 'law'];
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
    <ConsoleFrame title={t.pagesTitle} note={t.pagesHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && (
        <>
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
  const { count } = useFormats(zone);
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
  const pair = ({ name, label, hint, most, rows }: (typeof pairs)[number]) => (
    <fieldset key={name} className="stack tight pages-fact">
      <legend>{t[label] as string}</legend>
      {hint && (
        <p className="hint" id={`${name}-hint`}>
          {t[hint] as string}
        </p>
      )}
      <div className="fields">
        {(['en', 'ar'] as const).map((language) => {
          const field = {
            id: `fact-${name}.${language}`,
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
  );
  const filled = all - missing.length;
  return (
    <div className="pages-frame">
      <section className="panel stack">
        <PanelHead icon="edit" title={t.pagesFacts}>
          <p role="status">
            <State tone={view.shown ? 'good' : 'off'} icon={view.shown ? 'eye' : 'lock'}>
              {view.shown ? t.pagesShown : t.pagesHidden}
            </State>
          </p>
        </PanelHead>
        <div className="stack tight is-progress">
          <p className="small muted" id="pages-filled">
            {fill(t.pagesFilled, { done: count(filled), all: count(all) })}
          </p>
          <Meter used={filled} limit={all} label={t.pagesFacts} />
        </div>
        <form
          className="stack pages-form"
          onSubmit={(event) => {
            event.preventDefault();
            save(draft, view.shown || (event.nativeEvent as SubmitEvent).submitter?.id === 'pages-show');
          }}
        >
          <h3>{t.pagesGroupCompany}</h3>
          {pairs.filter(({ name }) => company.includes(name)).map(pair)}
          <h3>{t.pagesGroupContacts}</h3>
          <div className="fields">
            <label>
              {t.pagesEmail}
              <input
                id="fact-email"
                type="email"
                dir="ltr"
                maxLength={254}
                autoComplete="off"
                value={draft.email}
                onChange={(event) => change({ email: event.target.value })}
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
          <h3>{t.pagesGroupData}</h3>
          {view.backups && (
            <label className="short">
              {t.pagesBackup}
              <input
                id="fact-backupDays"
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
          )}
          {pairs.filter(({ name }) => !company.includes(name)).map(pair)}
          {missing.length > 0 && (
            <div id="pages-missing">
              <p>{t.pagesMissing}</p>
              <ul className="small">
                {missing.map((key) => (
                  <li key={key}>
                    <button
                      type="button"
                      className="text"
                      onClick={() => document.getElementById(`fact-${key}`)?.focus()}
                    >
                      {nameOf(key)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="actions">
            <Save
              id="pages-show"
              disabled={missing.length > 0}
              aria-describedby={missing.length ? 'pages-missing' : undefined}
            >
              {view.shown ? t.pagesSave : t.pagesShow}
            </Save>
            {view.shown ? (
              <button
                className="danger at-end"
                type="button"
                disabled={busy}
                onClick={() => save(draft, false)}
              >
                {t.pagesHide}
              </button>
            ) : (
              <Save className="quiet">{t.saveDraft}</Save>
            )}
          </div>
        </form>
      </section>
      <section className="panel stack pages-preview">
        <PanelHead icon="eye" title={t.pagesPreview} />
        <p className="muted">{t.pagesPreviewHelp}</p>
        {previews.map(([kind, title]) => (
          <details key={kind} name="pages-preview">
            <summary>{t[title]}</summary>
            <div className="legal-preview stack">
              <LegalWords kind={kind} details={draft} level="h4" />
            </div>
          </details>
        ))}
      </section>
    </div>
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
    <section className="panel stack">
      <PanelHead icon="link" title={t.metaAppTitle} />
      <p className="muted">{t.metaAppHelp}</p>
      {!addresses.webhookToken && (
        <p className="notice warning icon-notice">
          <Icon name="alert" size={20} />
          <span>{t.metaAppNoSecret}</span>
        </p>
      )}
      <ul className="lines">
        {rows.map(
          ([label, value]) =>
            value && (
              <li className="line line-wraps" key={label}>
                <span className="stack tight">
                  <strong>{t[label]}</strong>
                  <code className="code-address" dir="ltr">
                    {value}
                  </code>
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
    <section className="panel stack">
      <PanelHead icon="trash" title={t.metaAppRequests} />
      {!requests.length && <Empty title={t.metaAppNoRequests} />}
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
