'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Conversions as Read, LoggedConversion } from '../../src/conversions';
import type { Answer } from '../../src/meta-conversions';
import type { en } from '../language';
import { conversionNames, conversionStates, conversionWhy } from './conversion-words';
import { useList, useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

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
      {error && <LoadFault label={t.cvError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={4} label={t.loading} />}
      {value && (
        <>
          <Now settings={value.settings} failure={value.failure} />
          <Setup key={value.savedAt} settings={value.settings} failure={value.failure} />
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
    <section className="panel stack" aria-label={t.cvWho}>
      <PanelHead icon="send" title={t.cvWho}>
        <State tone={!settings.on ? 'off' : failure ? 'bad' : 'good'}>
          {t[settings.on ? 'flowOn' : 'flowOff']}
        </State>
      </PanelHead>
      {failure && (
        <p className="notice warning" role="alert">
          {t[failure === 'token' ? 'cvWhyToken' : 'cvWhyPermission']}
        </p>
      )}
      {!settings.on ? (
        <p>{t.cvIsOff}</p>
      ) : (
        <ul className="lines">
          <li className="icon-line">
            <Icon name="globe" />
            <span className="stack tight">
              <strong>{t.cvFromWebsite}</strong>
              <span>{t[settings.website === 'crm' ? 'cvWebsiteUs' : 'cvWebsiteThem']}</span>
            </span>
          </li>
          <li className="icon-line">
            <Icon name="chat" />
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
    <div className="stack tight panel-part">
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
          <Icon name="send" size={20} />
          {t.cvTry}
        </button>
      </div>
      <p className="hint">{t.cvTryHelp}</p>
      <p role="status">
        {answer && (
          <State tone={answer.took ? 'good' : answer.why === 'unknown' ? 'wait' : 'bad'}>
            {answer.took
              ? t.cvTryTaken
              : t[answer.why === 'unknown' ? 'cvTryUnknown' : conversionWhy[answer.why]]}
          </State>
        )}
      </p>
    </div>
  );
}

/** Out of the way once sales are reported and nothing is wrong. A test code means that the setup still goes on. */
function Setup({ settings, failure }: { settings: Settings | null; failure: Read['failure'] }) {
  const t = useText();
  const { busy, submit, run, ask } = useWorkspace();
  const send = useSend();
  const settled = !!settings?.on && !failure && !settings.test_code;
  const toggle = (name: string, label: Label, help: Label, on: boolean, look = 'choice') => (
    <label className={look}>
      <input type="checkbox" name={name} defaultChecked={on} />
      <span>
        {t[label]}
        <span className="hint">{t[help]}</span>
      </span>
    </label>
  );
  const form = (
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
      {toggle('on', 'cvOn', 'cvOnHelp', settings?.on ?? false, 'is-switch ends-switch')}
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
      <div className="choices">
        {toggle('chat', 'cvChat', 'cvChatHelp', settings?.chat ?? true)}
        {toggle('needsConsent', 'cvConsent', 'cvConsentHelp', settings?.needs_consent ?? true)}
        {toggle('contactDetails', 'cvDetails', 'cvDetailsHelp', settings?.contact_details ?? false)}
      </div>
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
      <div className="actions">
        <Save>{t.cvSave}</Save>
        {settings && (
          <button
            type="button"
            className="danger at-end"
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
  );
  return (
    <section aria-label={t.cvSetup}>
      {settled ? (
        <Fold icon="settings" label={t.cvSetup} className="opens-panel">
          {form}
        </Fold>
      ) : (
        <div className="panel stack">
          <PanelHead icon="settings" title={t.cvSetup} />
          {form}
        </div>
      )}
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
      <div className="stack tight">
        <div className="panel-head">
          <h2>{t.cvLog}</h2>
          <label className="inline-field">
            {t.cvShow}
            <select value={show} onChange={(event) => setShow(event.target.value as keyof typeof views)}>
              {Object.entries(views).map(([value, label]) => (
                <option key={value} value={value}>
                  {t[label]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted">{t.cvLogHelp}</p>
      </div>
      {failed && <LoadFault label={t.cvError} onRetry={retry} />}
      {!rows && !failed && <Skeleton rows={4} label={t.loading} />}
      {rows?.length === 0 &&
        (show === 'all' ? (
          <Empty icon="send" title={t.cvNone} />
        ) : (
          <Empty
            icon="filter"
            title={t.recNone}
            action={
              <button className="quiet" onClick={() => setShow('all')}>
                {t.clearChoices}
              </button>
            }
          />
        ))}
      {rows && rows.length > 0 && (
        <ul className="lines">
          {rows.map((row) => (
            <li key={row.id} className="happening rehearsal-row">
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

const looks: Record<LoggedConversion['state'], { tone: 'good' | 'wait' | 'bad' | 'off'; icon?: IconName }> = {
  queued: { tone: 'wait' },
  sending: { tone: 'wait' },
  sent: { tone: 'good' },
  unsure: { tone: 'wait', icon: 'help' },
  skipped: { tone: 'off' },
  failed: { tone: 'bad' },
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
      <div className="pair-line">
        <h3>
          {t[conversionNames[row.name]]} · <bdi>{money(row.amount, row.currency)}</bdi> ·{' '}
          <bdi>{row.customer}</bdi>
        </h3>
        <State {...looks[row.state]}>{t[conversionStates[row.state]]}</State>
      </div>
      {(row.reason || row.test) && (
        <p>
          {row.reason && t[conversionWhy[row.reason]]}
          {row.reason && row.test && ' '}
          {row.test && <span className="muted">({t.cvTest})</span>}
        </p>
      )}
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
