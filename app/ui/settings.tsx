'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { en } from '../language';
import Billing from './billing';
import CatalogueImport from './catalogue-import';
import Connections from './connections';
import { Page } from './frame';
import { fill, usePreferences, useText, type Locale } from './preferences';
import { ManageReplies } from './saved-replies';
import { useFormats, useWorkspace } from './session';
import { ThemeChoice } from './shell';
import Teams from './teams';

const sections: { slug: string; label: keyof typeof en; owner: boolean }[] = [
  { slug: '', label: 'preferences', owner: false },
  { slug: 'catalogue', label: 'catalogue', owner: false },
  { slug: 'team', label: 'team', owner: true },
  { slug: 'teams', label: 'teams', owner: true },
  { slug: 'hours', label: 'escalationSettings', owner: true },
  { slug: 'replies', label: 'manageReplies', owner: true },
  { slug: 'connections', label: 'connections', owner: true },
  { slug: 'plan', label: 'plan', owner: true },
  { slug: 'workspace', label: 'timeZone', owner: true },
];

export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  const owns = active.role === 'owner';
  const here = sections.find(({ slug }) => path === `/settings${slug && `/${slug}`}`);
  return (
    <div className={`settings ${here?.slug ? 'has-open' : ''}`}>
      <nav aria-label={t.settings}>
        {sections
          .filter(({ owner }) => owns || !owner)
          .map(({ slug, label }) => (
            <Link
              key={slug}
              href={`/settings${slug && `/${slug}`}`}
              aria-current={here?.slug === slug ? 'page' : undefined}
            >
              {t[label]}
            </Link>
          ))}
      </nav>
      <div className="stack">
        {here?.slug && (
          <Link className="line-link phone-only" href="/settings">
            {t.settings}
          </Link>
        )}
        {here?.owner && !owns ? (
          <section className="panel stack">
            <h1>{t[here.label]}</h1>
            <p>{t.denied}</p>
          </section>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

export function MyPreferences() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { busy, run, post, notify } = useWorkspace();
  return (
    <Page title={t.preferences} note={t.preferencesHelp}>
      <div className="section fields">
        <label>
          {t.displayLanguage}
          <select value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        <ThemeChoice />
      </div>
      <section className="section">
        <h2>{t.security}</h2>
        <p className="muted">{t.securityHelp}</p>
        <div>
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/revoke-other-sessions', {});
                notify('otherSessionsRevoked');
              })
            }
          >
            {t.signOutOthers}
          </button>
        </div>
      </section>
    </Page>
  );
}

export function TeamAccess() {
  const t = useText();
  const { snapshot, flags, busy, run, submit, post, write, ask } = useWorkspace();
  const [link, setLink] = useState('');
  return (
    <Page title={t.team}>
      <ul className="lines">
        {snapshot.staff.map((person) => (
          <li className="line" key={person.user_id}>
            <span>
              <strong>{person.name}</strong> <span className="muted small">{t[person.role]}</span>
            </span>
            {person.role !== 'owner' && (
              <button
                className="danger"
                disabled={busy}
                aria-label={`${t.revoke}: ${person.name}`}
                onClick={() =>
                  void ask({ title: person.name, detail: t.revokeConfirm, confirm: t.revoke }).then(
                    (agreed) => {
                      if (agreed) void run(() => write({ action: 'revoke', member: person.user_id }));
                    },
                  )
                }
              >
                {t.revoke}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="section"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const created = await post('/api/workspace', { action: 'invite', ...Object.fromEntries(fields) });
            setLink(created.url);
          })
        }
      >
        <h2>{t.invite}</h2>
        <div className="fields">
          <label>
            {t.email}
            <input
              type="email"
              autoComplete="off"
              name="email"
              required
              placeholder={flags.demo ? t.exampleEmail : undefined}
            />
          </label>
          <label>
            {t.role}
            <select name="role">
              <option value="agent">{t.agent}</option>
              <option value="manager">{t.manager}</option>
              <option value="finance">{t.finance}</option>
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {t.invite}
          </button>
        </div>
        {link && (
          <label>
            {t.invitation}
            <input value={link} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
          </label>
        )}
      </form>
    </Page>
  );
}

export function TeamGroups() {
  const t = useText();
  return (
    <Page title={t.teams} note={t.teamsHelp}>
      <Teams />
    </Page>
  );
}

const weekdays = [1, 2, 3, 4, 5, 6, 7];

export function WorkingHours() {
  const t = useText();
  const { locale } = usePreferences();
  const { snapshot, busy, submit, write } = useWorkspace();
  const policy = snapshot.escalationPolicy;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  if (!policy) return null;
  return (
    <Page title={t.escalationSettings} note={t.workHourHelp}>
      <form
        className="stack"
        key={JSON.stringify(policy)}
        onSubmit={(event) =>
          submit(event, (fields) =>
            write({
              action: 'escalation-policy',
              policy: {
                hours: weekdays
                  .filter((day) => fields.has(`working-${day}`))
                  .map((day) => ({
                    day,
                    opens: fields.get(`opens-${day}`),
                    closes: fields.get(`closes-${day}`),
                  })),
                holidays: String(fields.get('holidays')).split(/\s+/).filter(Boolean),
                warningMinutes: Number(fields.get('warningMinutes')),
                escalationMinutes: Number(fields.get('escalationMinutes')),
              },
            }),
          )
        }
      >
        <div>
          {weekdays.map((day) => {
            const shift = policy.hours.find((item) => item.day === day);
            const name = weekday.format(new Date(Date.UTC(2026, 0, day + 4)));
            return (
              <div className="workday" role="group" aria-label={name} key={day}>
                <label className="toggle">
                  <input name={`working-${day}`} type="checkbox" defaultChecked={!!shift} />
                  {name}
                </label>
                <label>
                  {t.opensAt}
                  <input name={`opens-${day}`} type="time" dir="ltr" defaultValue={shift?.opens ?? '09:00'} />
                </label>
                <label>
                  {t.closesAt}
                  <input
                    name={`closes-${day}`}
                    type="time"
                    dir="ltr"
                    defaultValue={shift?.closes ?? '17:00'}
                  />
                </label>
              </div>
            );
          })}
        </div>
        <div className="fields">
          <label>
            {t.warningMinutes}
            <input
              name="warningMinutes"
              type="number"
              min={1}
              max={1440}
              required
              defaultValue={policy.warningMinutes}
            />
          </label>
          <label>
            {t.escalationMinutes}
            <input
              name="escalationMinutes"
              type="number"
              min={2}
              max={1440}
              required
              defaultValue={policy.escalationMinutes}
            />
          </label>
        </div>
        <label>
          {t.holidayDates}
          <textarea name="holidays" dir="ltr" rows={3} defaultValue={policy.holidays.join('\n')} />
        </label>
        <div>
          <button className="primary" disabled={busy}>
            {t.saveEscalationSettings}
          </button>
        </div>
      </form>
    </Page>
  );
}

export function Replies() {
  const t = useText();
  return (
    <Page title={t.manageReplies}>
      <ManageReplies />
    </Page>
  );
}

export function ConnectedSystems() {
  const t = useText();
  return (
    <Page title={t.connections}>
      <Connections />
    </Page>
  );
}

export function Plan() {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  return (
    <Page title={t.plan}>
      <Billing workspace={active.id} locale={locale} timeZone={active.time_zone} />
    </Page>
  );
}

export function WorkspaceZone() {
  const t = useText();
  const { active, busy, submit, write } = useWorkspace();
  return (
    <Page title={t.timeZone}>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (fields) => write({ action: 'time-zone', timeZone: fields.get('timeZone') }))
        }
      >
        <label>
          {t.timeZone}
          <select name="timeZone" key={active.time_zone} defaultValue={active.time_zone}>
            {[...new Set([active.time_zone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </label>
        <div>
          <button disabled={busy} className="primary">
            {t.saveTimeZone}
          </button>
        </div>
      </form>
    </Page>
  );
}

/** Reads a price as people write it, in Latin or Arabic digits, and returns the smallest currency unit. */
export function minorUnits(text: string, digits: number) {
  const plain = text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace('٫', '.');
  const match = plain.match(/^(\d{1,10})(?:\.(\d+))?$/);
  if (!match || (match[2]?.length ?? 0) > digits) return;
  const amount = Number(match[1] + (match[2] ?? '').padEnd(digits, '0'));
  return amount > 0 && amount <= 1_000_000_000 ? amount : undefined;
}

export function Catalogue() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot, busy, run, write, refresh } = useWorkspace();
  const { money, count } = useFormats(active.time_zone);
  const [wrong, setWrong] = useState(false);
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency: active.currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return (
    <Page title={t.catalogue}>
      {snapshot.products.length === 0 ? (
        <p className="muted">{t.catalogueEmpty}</p>
      ) : (
        <ul className="lines">
          {snapshot.products.map((item) => (
            <li key={item.id} className="line">
              <span>
                {item.name} <bdi className="small muted">{item.sku}</bdi>
              </span>
              <bdi>{money(item.amount, item.currency)}</bdi>
            </li>
          ))}
        </ul>
      )}
      {active.role === 'owner' && (
        <>
          <form
            className="section"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const fields = new FormData(form);
              const amount = minorUnits(String(fields.get('price')), digits);
              setWrong(!amount);
              if (!amount) return;
              void run(async () => {
                await write({ action: 'product', sku: fields.get('sku'), name: fields.get('name'), amount });
                form.reset();
              });
            }}
          >
            <h2>{t.addProduct}</h2>
            <div className="fields">
              <label>
                {t.name}
                <input required name="name" maxLength={140} />
              </label>
              <label>
                {t.sku}
                <input required name="sku" maxLength={140} />
              </label>
              <label>
                {fill(t.price, { currency: active.currency })}
                <input
                  required
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={wrong}
                  aria-describedby={wrong ? 'price-error' : undefined}
                />
              </label>
            </div>
            {wrong && (
              <p id="price-error" className="notice warning" role="alert">
                {fill(t.priceInvalid, { digits: count(digits) })}
              </p>
            )}
            <div>
              <button disabled={busy} className="primary">
                {t.saveProduct}
              </button>
            </div>
          </form>
          <CatalogueImport
            workspace={active.id}
            locale={locale}
            onImported={async () => {
              await refresh();
            }}
          />
        </>
      )}
    </Page>
  );
}
