'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Conversions as Read, LoggedConversion } from '../../src/conversions';
import type { Answer } from '../../src/meta-conversions';
import type { en } from '../language';
import { conversionNames, conversionStates, conversionWhy } from './conversion-words';
import { useList, useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Settings = NonNullable<Read['settings']>;
const path = '/api/conversions';

function useSend() {
  const { post, refresh, notify } = useWorkspace();
  return async (action: object, said: Label = 'saved') => {
    await post(path, action);
    await refresh();
    notify(said);
  };
}

export function Conversions() {
  const t = useText();
  const { value, error, retry } = useRecord<Read>(path);
  return (
    <Page title={t.salesToMeta} note={t.salesToMetaHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.cvError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <Now settings={value.settings} failure={value.failure} />
          <Setup key={value.savedAt} settings={value.settings} />
          {(value.settings || value.rows.length > 0) && <Log />}
        </>
      )}
    </Page>
  );
}

/** Says in words who tells Meta what, so that nobody has to work it out from the choices below. */
function Now({ settings, failure }: { settings: Settings | null; failure: Read['failure'] }) {
  const t = useText();
  if (!settings) return null;
  return (
    <section className="section" aria-label={t.cvWho}>
      <h2>{t.cvWho}</h2>
      {failure && (
        <p className="notice warning" role="alert">
          {t[failure === 'token' ? 'cvWhyToken' : 'cvWhyPermission']}
        </p>
      )}
      {!settings.on ? (
        <p>{t.cvIsOff}</p>
      ) : (
        <ul className="lines">
          <li className="line">
            <span className="stack tight">
              <strong>{t.cvFromWebsite}</strong>
              <span>{t[settings.website === 'crm' ? 'cvWebsiteUs' : 'cvWebsiteThem']}</span>
            </span>
          </li>
          <li className="line">
            <span className="stack tight">
              <strong>{t.cvFromChat}</strong>
              <span>{t[settings.chat ? 'cvChatUs' : 'cvChatNobody']}</span>
            </span>
          </li>
        </ul>
      )}
      {settings.on && settings.test_code && <p className="notice warning">{t.cvTesting}</p>}
      {settings.test_code && <Try />}
    </section>
  );
}

function Try() {
  const t = useText();
  const { busy, run, post, refresh } = useWorkspace();
  const [answer, setAnswer] = useState<Answer>();
  return (
    <div className="stack tight">
      <div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setAnswer(undefined);
              setAnswer((await post(path, { action: 'try' })).tried);
              await refresh();
            })
          }
        >
          {t.cvTry}
        </button>
      </div>
      <p className="hint">{t.cvTryHelp}</p>
      <p role="status">
        {answer &&
          (answer.took
            ? t.cvTryTaken
            : t[answer.why === 'unknown' ? 'cvTryUnknown' : conversionWhy[answer.why]])}
      </p>
    </div>
  );
}

function Setup({ settings }: { settings: Settings | null }) {
  const t = useText();
  const { busy, submit, run, ask } = useWorkspace();
  const send = useSend();
  const toggle = (name: string, label: Label, help: Label | null, on: boolean) => (
    <label className="choice">
      <input type="checkbox" name={name} defaultChecked={on} />
      <span>
        {t[label]}
        {help && <span className="hint">{t[help]}</span>}
      </span>
    </label>
  );
  return (
    <section className="section" aria-label={t.cvSetup}>
      <h2>{t.cvSetup}</h2>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const text = (name: string) => String(fields.get(name)).trim();
            await send({
              action: 'save',
              on: fields.has('on'),
              dataset: text('dataset'),
              ...(text('token') && { token: text('token') }),
              website: fields.get('website'),
              chat: fields.has('chat'),
              needsConsent: fields.has('needsConsent'),
              contactDetails: fields.has('contactDetails'),
              testCode: text('testCode') || null,
            });
          })
        }
      >
        <div className="fields">
          <label>
            {t.cvDataset}
            <input
              name="dataset"
              required
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              pattern="\d{5,30}"
              defaultValue={settings?.dataset}
            />
            <span className="hint">{t.cvDatasetHelp}</span>
          </label>
          <label>
            {t.cvToken}
            <input
              name="token"
              type="password"
              required={!settings}
              dir="ltr"
              autoComplete="new-password"
              minLength={20}
              maxLength={1000}
            />
            <span className="hint">{t[settings ? 'cvTokenKept' : 'cvTokenHelp']}</span>
          </label>
        </div>
        <fieldset className="stack tight choices">
          <legend>{t.cvOwner}</legend>
          {(
            [
              ['website', 'cvOwnerWebsite', 'cvOwnerWebsiteHelp'],
              ['crm', 'cvOwnerUs', 'cvOwnerUsHelp'],
            ] as const
          ).map(([value, label, help]) => (
            <label className="choice" key={value}>
              <input
                type="radio"
                name="website"
                value={value}
                defaultChecked={(settings?.website ?? 'website') === value}
              />
              <span>
                {t[label]}
                <span className="hint">{t[help]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {toggle('chat', 'cvChat', 'cvChatHelp', settings?.chat ?? true)}
        {toggle('needsConsent', 'cvConsent', 'cvConsentHelp', settings?.needs_consent ?? true)}
        {toggle('contactDetails', 'cvDetails', 'cvDetailsHelp', settings?.contact_details ?? false)}
        <label>
          {t.cvTestCode}
          <input
            name="testCode"
            dir="ltr"
            autoComplete="off"
            pattern="[A-Za-z0-9_\-]{3,60}"
            defaultValue={settings?.test_code ?? ''}
          />
          <span className="hint">{t.cvTestCodeHelp}</span>
        </label>
        {toggle('on', 'cvOn', 'cvOnHelp', settings?.on ?? false)}
        <div className="row">
          <button className="primary" disabled={busy}>
            {t.cvSave}
          </button>
          {settings && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void ask({ title: t.cvRemove, detail: t.cvRemoveAsk, confirm: t.remove }).then((agreed) => {
                  if (agreed) void run(() => send({ action: 'remove' }));
                })
              }
            >
              {t.cvRemove}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

const views = { all: 'cvAll', sent: 'cvSent', waiting: 'cvOpen', not_sent: 'cvSkipped' } as const;

function Log() {
  const t = useText();
  const [show, setShow] = useState<keyof typeof views>('all');
  const { rows, more, busy, failed, retry, showMore } = useList<LoggedConversion>(`${path}?show=${show}`);
  return (
    <section className="section" aria-label={t.cvLog}>
      <h2>{t.cvLog}</h2>
      <p className="muted">{t.cvLogHelp}</p>
      <label>
        {t.cvShow}
        <select value={show} onChange={(event) => setShow(event.target.value as keyof typeof views)}>
          {Object.entries(views).map(([value, label]) => (
            <option key={value} value={value}>
              {t[label]}
            </option>
          ))}
        </select>
      </label>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.cvError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {rows?.length === 0 && <p>{t[show === 'all' ? 'cvNone' : 'noMatches']}</p>}
      {rows && rows.length > 0 && (
        <ul className="lines">
          {rows.map((row) => (
            <li key={row.id} className="stack tight rehearsal-row">
              <Event row={row} />
            </li>
          ))}
        </ul>
      )}
      {more && (
        <div>
          <button className="quiet" disabled={busy} onClick={() => void showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </section>
  );
}

/** The names Meta gives to what an event carries, in words an owner knows. */
const carried: Record<string, Label> = {
  ctwa_clid: 'cvHasClick',
  fbc: 'cvHasClick',
  client_user_agent: 'cvHasBrowser',
  fbp: 'cvHasBrowser',
  client_ip_address: 'cvHasIp',
  em: 'cvHasEmail',
  ph: 'cvHasPhone',
  page_scoped_user_id: 'cvHasPerson',
  ig_sid: 'cvHasPerson',
  page_id: 'cvHasAccount',
  whatsapp_business_account_id: 'cvHasAccount',
  instagram_business_account_id: 'cvHasAccount',
};

function Event({ row }: { row: LoggedConversion }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
  const send = useSend();
  const act = (action: object, label: Label) => (
    <button
      className="quiet"
      disabled={busy}
      onClick={() => void run(() => send({ event: row.id, ...action }))}
    >
      {t[label]}
      <span className="sr-only">: {row.customer}</span>
    </button>
  );
  const known = [...new Set(row.matched.map((name) => t[carried[name]]))];
  return (
    <>
      <h3>
        {t[conversionNames[row.name]]} · <bdi>{money(row.amount, row.currency)}</bdi> ·{' '}
        <bdi>{row.customer}</bdi>
      </h3>
      <p className={['failed', 'unsure'].includes(row.state) ? 'notice warning' : undefined}>
        <strong>{t[conversionStates[row.state]]}</strong>
        {row.test && ` · ${t.cvTest}`}
        {row.reason && <> · {t[conversionWhy[row.reason]]}</>}
      </p>
      <p className="small muted">
        {t[row.place === 'chat' ? 'cvFromChat' : 'cvFromWebsite']} ·{' '}
        <time dateTime={row.occurred_at}>{date(row.occurred_at)}</time>
        {row.settled_by && (
          <>
            {' · '}
            {fill(t.cvSettledBy, { name: `\u2068${row.settled_by}\u2069` })}
          </>
        )}
      </p>
      {row.state === 'unsure' && (
        <>
          <p>{t.cvUnsureHelp}</p>
          <div className="row">
            {act({ action: 'settle', arrived: true }, 'cvArrived')}
            {act({ action: 'settle', arrived: false }, 'cvNotArrived')}
          </div>
        </>
      )}
      {row.state === 'failed' && <div>{act({ action: 'again' }, 'cvAgain')}</div>}
      <details>
        <summary>
          {t.cvDetailsOf}
          <span className="sr-only">: {row.customer}</span>
        </summary>
        <dl className="facts">
          <dt>{t.cvNumber}</dt>
          <dd>
            <bdi dir="ltr">{row.event_id}</bdi>
          </dd>
          {known.length > 0 && (
            <>
              <dt>{t.cvCarried}</dt>
              <dd>{new Intl.ListFormat(locale, { type: 'conjunction' }).format(known)}</dd>
            </>
          )}
          {row.answer_code !== null && (
            <>
              <dt>{t.cvCode}</dt>
              <dd>
                <bdi dir="ltr">{row.answer_code}</bdi>
              </dd>
            </>
          )}
          {row.trace && (
            <>
              <dt>{t.cvTrace}</dt>
              <dd>
                <bdi dir="ltr">{row.trace}</bdi>
              </dd>
            </>
          )}
        </dl>
        <p>
          <Link href={`/overview/evidence?order=${row.ref}`} prefetch={false}>
            {t.cvOrder}
          </Link>
        </p>
      </details>
    </>
  );
}
