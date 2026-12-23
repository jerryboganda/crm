'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { en } from '../language';
import Billing from './billing';
import CatalogueImport from './catalogue-import';
import Connections from './connections';
import { Page } from './frame';
import { InviteForm, PendingInvitations } from './invitations';
import { usePreferences, useText, type Locale } from './preferences';
import { ProductForm } from './product-form';
import { ManageReplies } from './saved-replies';
import { AuthenticatorSettings } from './security';
import { useFormats, useWorkspace } from './session';
import { MyLanguages } from './sharing';
import { ThemeChoice } from './shell';
import { DelayLimit } from './site-form';
import { StockList } from './stock-list';
import Teams from './teams';

/** `for` names who may open a section. Left out, everyone may. */
const sections: { slug: string; label: keyof typeof en; for?: string[] }[] = [
  { slug: '', label: 'preferences' },
  { slug: 'workspace', label: 'businessDetails', for: ['owner'] },
  { slug: 'look', label: 'look', for: ['owner'] },
  { slug: 'address', label: 'webAddress', for: ['owner'] },
  { slug: 'catalogue', label: 'catalogue' },
  { slug: 'team', label: 'team', for: ['owner'] },
  { slug: 'teams', label: 'teams', for: ['owner'] },
  { slug: 'channels', label: 'channelsTitle', for: ['owner'] },
  { slug: 'sharing', label: 'routingSettings', for: ['owner'] },
  { slug: 'hours', label: 'escalationSettings', for: ['owner'] },
  { slug: 'replies', label: 'manageReplies', for: ['owner'] },
  { slug: 'answers', label: 'answersTitle', for: ['owner', 'manager', 'agent'] },
  { slug: 'ai', label: 'aiTitle', for: ['owner', 'manager'] },
  { slug: 'accuracy', label: 'accuracyTitle', for: ['owner', 'manager'] },
  { slug: 'followups', label: 'autoFollowups', for: ['owner', 'manager'] },
  { slug: 'history', label: 'outreachHistory', for: ['owner', 'manager'] },
  { slug: 'connections', label: 'connections', for: ['owner'] },
  { slug: 'support', label: 'supportAccess', for: ['owner'] },
  { slug: 'plan', label: 'plan', for: ['owner'] },
];

export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  const allowed = (section: (typeof sections)[number]) => section.for?.includes(active.role) ?? true;
  const here = sections.find(({ slug }) => path === `/settings${slug && `/${slug}`}`);
  return (
    <div className={`settings ${here?.slug ? 'has-open' : ''}`}>
      <nav aria-label={t.settings}>
        {sections.filter(allowed).map(({ slug, label }) => (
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
        {here && !allowed(here) ? (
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
      <MyLanguages />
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
      <AuthenticatorSettings />
    </Page>
  );
}

export function TeamAccess() {
  const t = useText();
  const { flags, snapshot, busy, run, write, ask } = useWorkspace();
  return (
    <Page title={t.team}>
      <ul className="lines">
        {snapshot.staff.map((person) => (
          <li className="line line-wraps" key={person.user_id}>
            <span>
              <strong>{person.name}</strong> <span className="muted small">{t[person.role]}</span>
            </span>
            {person.role !== 'owner' && (
              <div className="row">
                {flags.emailRecovery && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.authenticatorReset}: ${person.name}`}
                    onClick={() =>
                      void ask({
                        title: person.name,
                        detail: t.authenticatorResetConfirm,
                        confirm: t.authenticatorReset,
                      }).then((agreed) => {
                        if (agreed)
                          void run(() => write({ action: 'reset-authenticator', member: person.user_id }));
                      })
                    }
                  >
                    {t.authenticatorReset}
                  </button>
                )}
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
              </div>
            )}
          </li>
        ))}
      </ul>
      <PendingInvitations />
      <InviteForm />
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
      <DelayLimit />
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

export function Catalogue() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot, refresh } = useWorkspace();
  return (
    <Page title={t.catalogue}>
      {snapshot.products.length === 0 ? <p className="muted">{t.catalogueEmpty}</p> : <StockList />}
      {active.role === 'owner' && (
        <>
          <ProductForm />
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
