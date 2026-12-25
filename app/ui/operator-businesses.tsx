'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusinessesView } from '../../src/platform/businesses';
import type { en } from '../language';
import { AgreementFields, agreementOf } from './by-hand';
import { LinkToShare } from './copy-field';
import { ConsoleFrame } from './operator';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useSession } from './session';
import { ThreadLoader } from './thread-line';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Business = BusinessesView['businesses'][number];
type Made = { id: string; url?: string };
type Act = (action: object) => Promise<Made | undefined>;
const standings: Record<Business['standing'], keyof typeof en> = {
  trial: 'opsTrials',
  active: 'bizOnPlan',
  grace: 'opsLate',
  restricted: 'opsEnded',
  open: 'bizNoPlan',
};
const caps = [
  ['seats', 'planSeats', 1],
  ['channels', 'opsLimitChannels', 1],
  ['numbers', 'bizNumbers', 0],
] as const;
const capsOf = (fields: FormData) =>
  Object.fromEntries(caps.map(([name]) => [name, fields.get(name) === '' ? null : Number(fields.get(name))]));

export function OperatorBusinesses() {
  const t = useText();
  const { notify, run, post } = useSession();
  const { count } = useFormats(zone);
  const [seen, setSeen] = useState<BusinessesView>();
  const [failed, setFailed] = useState<'operatorDenied' | 'bizLoadError'>();
  const [find, setFind] = useState('');
  // Only a list that is cut short has to ask the server for a name.
  const [long, setLong] = useState(false);
  const asked = long ? find.trim() : '';
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const query = asked && `?${new URLSearchParams({ find: asked })}`;
      const response = await fetch(`/api/operator/businesses${query}`, { cache: 'no-store' });
      if (turn !== latest.current) return;
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'bizLoadError');
      const view: BusinessesView = await response.json();
      if (turn !== latest.current) return;
      setSeen(view);
      if (!asked) setLong(view.more);
      setFailed(undefined);
    } catch {
      setFailed('bizLoadError');
    }
  }, [asked]);
  useEffect(() => {
    const wait = setTimeout(() => void load(), asked ? 300 : 0);
    return () => clearTimeout(wait);
  }, [load, asked]);
  const act: Act = async (action) => {
    let made: Made | undefined;
    await run(async () => {
      try {
        made = await post('/api/operator/businesses', action);
        notify('saved');
      } finally {
        await load();
      }
    });
    return made;
  };
  const wanted = find.trim().toLocaleLowerCase();
  const shown = seen?.businesses.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));

  return (
    <ConsoleFrame title={t.bizTitle} back>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'bizLoadError' && (
            <button className="quiet" onClick={() => void load()}>
              {t.retry}
            </button>
          )}
        </div>
      )}
      {!seen && !failed && <ThreadLoader label={t.loading} />}
      {seen && shown && failed !== 'operatorDenied' && (
        <>
          <p className="muted">{t.bizHelp}</p>
          <Create view={seen} act={act} first={!seen.businesses.length && !asked} />
          <section className="section">
            <h2>{t.clients}</h2>
            {!seen.businesses.length && !asked && <p className="muted">{t.clientsNone}</p>}
            {(find || seen.businesses.length > 5) && (
              <label>
                {t.bizFind}
                <input
                  type="search"
                  value={find}
                  onChange={(event) => setFind(event.target.value)}
                  dir="auto"
                />
              </label>
            )}
            {seen.more && (
              <p className="small muted">{fill(t.bizMore, { count: count(seen.businesses.length) })}</p>
            )}
            {find && !shown.length && <p role="status">{t.bizNoMatch}</p>}
            <ul className="lines">
              {shown.map((business) => (
                <One key={business.id} business={business} act={act} links={seen.links} />
              ))}
            </ul>
          </section>
        </>
      )}
    </ConsoleFrame>
  );
}

function Caps({ business }: { business?: Business }) {
  const t = useText();
  return (
    <>
      <p className="small muted">{t.bizCapsHelp}</p>
      <div className="fields">
        {caps.map(([name, label, least]) => (
          <label key={name}>
            {t[label]}
            <input
              name={name}
              type="number"
              inputMode="numeric"
              min={least}
              max={1000}
              step={1}
              defaultValue={business?.[`own_${name}`] ?? ''}
            />
          </label>
        ))}
      </div>
    </>
  );
}

function Create({ view, act, first }: { view: BusinessesView; act: Act; first: boolean }) {
  const t = useText();
  const { busy } = useSession();
  const { locale } = usePreferences();
  // One id for each attempt, so a lost answer that is asked for again makes no second business.
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [made, setMade] = useState<Made & { name: string }>();
  const [byHand, setByHand] = useState(false);
  return (
    <section className="section">
      <h2>{t.bizCreate}</h2>
      <p className="muted">{t.bizCreateHelp}</p>
      {made?.url && (
        <LinkToShare value={made.url} name={made.name} hint={view.links ? t.bizLinkByHand : t.bizLinkSent} />
      )}
      <details open={first}>
        <summary>{t.bizDetails}</summary>
        <form
          className="stack"
          key={request}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const name = String(fields.get('name'));
            void act({
              action: 'create',
              request,
              name,
              ...Object.fromEntries(
                ['admin', 'locale', 'currency', 'timeZone'].map((field) => [field, fields.get(field)]),
              ),
              ...capsOf(fields),
              agreement: byHand ? agreementOf(fields, view.plans) : null,
            }).then((result) => {
              if (!result) return;
              setMade({ ...result, name });
              setByHand(false);
              setRequest(crypto.randomUUID());
            });
          }}
        >
          <div className="fields">
            <label>
              {t.business}
              <input name="name" required maxLength={140} dir="auto" autoComplete="off" />
            </label>
            <label>
              {t.bizAdmin}
              <input name="admin" type="email" required maxLength={254} dir="ltr" autoComplete="off" />
            </label>
            <label>
              {t.businessLanguage}
              <select name="locale" defaultValue={locale}>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </label>
            <label>
              {t.currency}
              <select name="currency" defaultValue="USD">
                {Intl.supportedValuesOf('currency').map((code) => (
                  <option key={code}>{code}</option>
                ))}
              </select>
            </label>
            <label>
              {t.timeZone}
              <select name="timeZone" defaultValue={zone}>
                {[...new Set([zone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((one) => (
                  <option key={one}>{one}</option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="choices stack">
            <legend>{t.plan}</legend>
            <label className="choice">
              <input type="radio" name="how" checked={!byHand} onChange={() => setByHand(false)} />
              <span>
                <strong>{view.trials ? t.bizTrial : t.bizFree}</strong>
                <span className="hint">{view.trials ? t.bizTrialHelp : t.bizFreeHelp}</span>
              </span>
            </label>
            <label className="choice">
              <input
                type="radio"
                name="how"
                checked={byHand}
                disabled={!view.plans.length}
                onChange={() => setByHand(true)}
              />
              <span>
                <strong>{t.bizByHand}</strong>
                <span className="hint">{view.plans.length ? t.bizByHandHelp : t.bizByHandNone}</span>
              </span>
            </label>
          </fieldset>
          {!view.plans.length && (
            <p>
              <Link href="/operator/plans" className="line-link">
                {t.handAdd}
              </Link>
            </p>
          )}
          {byHand && <AgreementFields plans={view.plans} plan={view.plans[0]} />}
          <fieldset className="stack">
            <legend>{t.bizCaps}</legend>
            <Caps />
          </fieldset>
          <div>
            <button className="primary" disabled={busy}>
              {t.bizCreate}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}

function One({ business, act, links }: { business: Business; act: Act; links: boolean }) {
  const t = useText();
  const { busy, ask } = useSession();
  const { locale } = usePreferences();
  const { count, date } = useFormats(zone);
  const [link, setLink] = useState<string>();
  const workspace = business.id;
  const day = (at: string, timeZone = zone) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(new Date(at));
  const of = (used: number, all: number | null) =>
    all === null ? count(used) : fill(t.planOf, { used: count(used), all: count(all) });
  const size = (bytes: number) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(
      bytes / 1_048_576,
    );
  const full = (used: number, all: number | null) => all !== null && used >= all;
  const figures: [label: string, value: string, note?: string | false][] = [
    [
      t.bizSeats,
      of(business.seats_used, business.seats),
      full(business.seats_used, business.seats) && t.bizFull,
    ],
    [
      t.bizAtWork,
      count(business.at_work),
      business.most_at_once !== null &&
        fill(t.bizMost, { count: count(business.most_at_once), date: day(business.most_on!, 'UTC') }),
    ],
    [
      t.opsLimitChannels,
      of(business.channels_used, business.channels),
      full(business.channels_used, business.channels) && t.bizFull,
    ],
    [
      t.bizNumbers,
      of(business.numbers_used, business.numbers),
      full(business.numbers_used, business.numbers) && t.bizFull,
    ],
    ...(business.messages === null
      ? []
      : [[t.planMessagesUsed, of(business.messages, business.messages_allowed)] as [string, string]]),
    ...(business.ai === null
      ? []
      : [[t.planAiUsed, of(business.ai, business.ai_allowed)] as [string, string]]),
    ...(business.stored_bytes === null
      ? []
      : [[t.planStorage, size(business.stored_bytes)] as [string, string]]),
  ];
  const named = (label: string) => `${label}: ${business.name}`;
  const waiting = business.seats_used === 0;
  return (
    <m.li layout="position" className="business">
      <div className="stack tight">
        <h3>
          <bdi>{business.name}</bdi>
        </h3>
        <span className="small">
          {business.suspended_at ? (
            <strong className="is-late">
              {fill(t.bizSuspendedSince, { date: date(business.suspended_at) })}
            </strong>
          ) : business.closing ? (
            t.bizClosing
          ) : waiting ? (
            t.bizWaiting
          ) : (
            t[standings[business.standing]]
          )}
        </span>
        {business.suspended_for && (
          <span className="small">
            <bdi>{business.suspended_for}</bdi>
          </span>
        )}
        {business.admin_email && (
          <span className="small muted">
            {fill(t.bizLinkOpen, { email: business.admin_email, date: day(business.admin_until!) })}
          </span>
        )}
      </div>
      <dl className="business-use">
        {figures.map(([label, value, note]) => (
          <div key={label}>
            <dt className="small muted">{label}</dt>
            <dd>
              <strong>{value}</strong>
              {note && <span className="small muted">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {link && (
        <LinkToShare value={link} name={business.name} hint={links ? t.bizLinkByHand : t.bizLinkSent} />
      )}
      <div className="business-acts">
        {waiting && (
          <details>
            <summary aria-label={named(t.bizNewLink)}>{t.bizNewLink}</summary>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                const admin = new FormData(event.currentTarget).get('admin');
                void act({ action: 'admin-link', workspace, admin }).then((made) => setLink(made?.url));
              }}
            >
              <p className="muted">{t.bizNewLinkHelp}</p>
              <label>
                {t.bizAdmin}
                <input
                  name="admin"
                  type="email"
                  required
                  maxLength={254}
                  dir="ltr"
                  autoComplete="off"
                  defaultValue={business.admin_email ?? ''}
                />
              </label>
              <div>
                <button className="primary" disabled={busy}>
                  {t.bizNewLink}
                </button>
              </div>
            </form>
          </details>
        )}
        <details>
          <summary aria-label={named(t.bizCaps)}>{t.bizCaps}</summary>
          <form
            className="stack"
            key={caps.map(([name]) => business[`own_${name}`]).join()}
            onSubmit={(event) => {
              event.preventDefault();
              void act({ action: 'limits', workspace, ...capsOf(new FormData(event.currentTarget)) });
            }}
          >
            <Caps business={business} />
            <div>
              <button className="quiet" disabled={busy}>
                {t.bizSaveCaps}
              </button>
            </div>
          </form>
        </details>
        {business.suspended_at ? (
          <button
            className="primary"
            disabled={busy}
            aria-label={named(t.bizRestore)}
            onClick={() =>
              void ask({ title: t.bizRestoreAsk, detail: t.bizRestoreHelp, confirm: t.bizRestore }).then(
                (agreed) => {
                  if (agreed) void act({ action: 'restore', workspace });
                },
              )
            }
          >
            {t.bizRestore}
          </button>
        ) : (
          !business.closing && (
            <details>
              <summary aria-label={named(t.bizSuspend)}>{t.bizSuspend}</summary>
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  const reason = new FormData(event.currentTarget).get('reason');
                  void act({ action: 'suspend', workspace, reason });
                }}
              >
                <p className="muted">{t.bizSuspendHelp}</p>
                <label>
                  {t.bizReason}
                  <textarea name="reason" rows={2} minLength={3} maxLength={300} required dir="auto" />
                </label>
                <div>
                  <button className="danger" disabled={busy}>
                    {t.bizSuspend}
                  </button>
                </div>
              </form>
            </details>
          )
        )}
      </div>
    </m.li>
  );
}
