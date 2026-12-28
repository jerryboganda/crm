'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusinessesView } from '../../src/platform/businesses';
import type { en } from '../language';
import { AgreementFields, agreementOf } from './by-hand';
import { ConsoleFrame } from './console-frame';
import { LinkToShare } from './copy-field';
import { CurrencyOptions } from './currency-options';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useSession } from './session';
import { Meter, SearchBox, State } from './toolbar';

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
const tones = { trial: 'off', active: 'good', grace: 'bad', restricted: 'off', open: 'off' } as const;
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
    <ConsoleFrame title={t.bizTitle} note={t.bizHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton label={t.loading} />}
      {seen && shown && (
        <>
          <Create view={seen} act={act} first={!seen.businesses.length && !asked} />
          <section className="panel stack">
            <PanelHead icon="building" title={t.clients} />
            {!seen.businesses.length && !asked && <Empty title={t.clientsNone} />}
            {(find || seen.businesses.length >= 8) && (
              <SearchBox label={t.bizFind} placeholder={t.bizFind} value={find} onChange={setFind} />
            )}
            {seen.more && (
              <p className="small muted">{fill(t.bizMore, { count: count(seen.businesses.length) })}</p>
            )}
            {find && !shown.length && (
              <div className="stack tight">
                <p role="status">{t.bizNoMatch}</p>
                <div>
                  <button className="quiet" onClick={() => setFind('')}>
                    {t.clearChoices}
                  </button>
                </div>
              </div>
            )}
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
  // The link is shown once and matters most now, so the eye and the keyboard go to it from the foot of the form.
  const link = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (made?.url) link.current?.focus();
  }, [made]);
  return (
    <section className="panel stack">
      <PanelHead icon="plus" title={t.bizCreate} />
      <p className="muted">{t.bizCreateHelp}</p>
      {made?.url && (
        <div ref={link} tabIndex={-1} className="made-link" key={made.id}>
          <LinkToShare
            value={made.url}
            name={made.name}
            hint={view.links ? t.bizLinkByHand : t.bizLinkSent}
          />
        </div>
      )}
      <Fold icon="plus" label={t.bizDetails} look={first ? 'quiet' : 'primary'} open={first}>
        <form
          className="stack numbered"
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
          <fieldset className="stack">
            <legend>{t.bizStepBusiness}</legend>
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
                  <CurrencyOptions />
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
          </fieldset>
          <fieldset className="stack">
            <legend>{t.plan}</legend>
            <div className="choices">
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
            </div>
            {!view.plans.length && (
              <p>
                <Link href="/operator/plans" className="line-link">
                  {t.handAdd}
                </Link>
              </p>
            )}
            {byHand && <AgreementFields plans={view.plans} plan={view.plans[0]} />}
          </fieldset>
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
      </Fold>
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
  const figures: { label: string; value: string; used?: number; limit?: number | null; note?: string }[] = [
    {
      label: t.bizSeats,
      value: of(business.seats_used, business.seats),
      used: business.seats_used,
      limit: business.seats,
    },
    {
      label: t.opsLimitChannels,
      value: of(business.channels_used, business.channels),
      used: business.channels_used,
      limit: business.channels,
    },
    {
      label: t.bizNumbers,
      value: of(business.numbers_used, business.numbers),
      used: business.numbers_used,
      limit: business.numbers,
    },
    ...(business.messages === null
      ? []
      : [
          {
            label: t.planMessagesUsed,
            value: of(business.messages, business.messages_allowed),
            used: business.messages,
            limit: business.messages_allowed,
          },
        ]),
    ...(business.ai === null
      ? []
      : [
          {
            label: t.planAiUsed,
            value: of(business.ai, business.ai_allowed),
            used: business.ai,
            limit: business.ai_allowed,
          },
        ]),
    {
      label: t.bizAtWork,
      value: count(business.at_work),
      note:
        business.most_at_once === null
          ? undefined
          : fill(t.bizMost, { count: count(business.most_at_once), date: day(business.most_on!, 'UTC') }),
    },
    ...(business.stored_bytes === null ? [] : [{ label: t.planStorage, value: size(business.stored_bytes) }]),
  ];
  const named = (label: string) => `${label}: ${business.name}`;
  const opens = (label: string) => (
    <span>
      {label}
      <span className="sr-only">: {business.name}</span>
    </span>
  );
  const acts = `acts-${business.id}`;
  const waiting = business.seats_used === 0;
  return (
    <m.li layout="position" className="business">
      <div className="stack tight">
        <div className="pair-line">
          <h3>
            <bdi>{business.name}</bdi>
          </h3>
          {business.suspended_at ? (
            <State tone="bad" icon="pause">
              {fill(t.bizSuspendedSince, { date: date(business.suspended_at) })}
            </State>
          ) : business.closing ? (
            <State tone="bad" icon="clock">
              {t.bizClosing}
            </State>
          ) : waiting ? (
            <State tone="wait">{t.bizWaiting}</State>
          ) : (
            <State tone={tones[business.standing]} icon={business.standing === 'trial' ? 'clock' : undefined}>
              {t[standings[business.standing]] as string}
            </State>
          )}
        </div>
        {business.suspended_for && (
          <p className="small">
            <bdi>{business.suspended_for}</bdi>
          </p>
        )}
        {business.admin_email && (
          <p className="small muted">
            {fill(t.bizLinkOpen, { email: business.admin_email, date: day(business.admin_until!) })}
          </p>
        )}
      </div>
      <dl className="business-use">
        {figures.map(({ label, value, used = 0, limit, note }) => (
          <div key={label}>
            <dt className="small muted">{label}</dt>
            <dd>
              <strong>{value}</strong>
              {!!limit && <Meter used={used} limit={limit} label={named(label)} />}
              {typeof limit === 'number' && used >= limit && <State tone="bad">{t.bizFull}</State>}
              {note && <span className="small muted">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {link && (
        <LinkToShare value={link} name={business.name} hint={links ? t.bizLinkByHand : t.bizLinkSent} />
      )}
      <div className="actions">
        {waiting && (
          <Fold icon="link" label={opens(t.bizNewLink)} name={acts}>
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
          </Fold>
        )}
        <Fold icon="dials" label={opens(t.bizCaps)} name={acts}>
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
        </Fold>
        {business.suspended_at ? (
          <button
            className="primary with-icon"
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
            <Icon name="play" size={20} />
            {t.bizRestore}
          </button>
        ) : (
          !business.closing && (
            <Fold icon="pause" label={opens(t.bizSuspend)} name={acts} className="at-end">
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
            </Fold>
          )
        )}
      </div>
    </m.li>
  );
}
