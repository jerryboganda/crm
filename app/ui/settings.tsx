'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { can, type Permission } from '../../src/permissions';
import type { en } from '../language';
import { MorningEmail } from './care';
import CatalogueImport from './catalogue-import';
import Connections from './connections';
import { Page } from './frame';
import { usePreferences, useText, type Locale } from './preferences';
import { ProductForm } from './product-form';
import { ManageReplies } from './saved-replies';
import { AuthenticatorSettings } from './security';
import { useFormats, useWorkspace } from './session';
import { MyLanguages } from './sharing';
import { DelayLimit } from './site-form';
import { StockList } from './stock-list';
import Teams from './teams';
import { ThemeChoice } from './theme-choice';

/** `for` names who may open a section, and `may` the right that somebody needs. Left out, everyone may. */
type Section = { slug: string; label: keyof typeof en; for?: string[]; may?: Permission };
const groups: { label: keyof typeof en; sections: Section[] }[] = [
  {
    label: 'groupYou',
    sections: [
      { slug: '', label: 'preferences' },
      { slug: 'device', label: 'thisDevice' },
    ],
  },
  {
    label: 'groupBusiness',
    sections: [
      { slug: 'workspace', label: 'businessDetails', for: ['owner'] },
      { slug: 'alerts', label: 'alertsTitle', for: ['owner'] },
      { slug: 'look', label: 'look', for: ['owner'] },
      { slug: 'address', label: 'webAddress', for: ['owner'] },
      { slug: 'catalogue', label: 'catalogue' },
      { slug: 'attributes', label: 'attributes', for: ['owner', 'manager'] },
      { slug: 'stages', label: 'stagesTitle', for: ['owner', 'manager'] },
      { slug: 'cases', label: 'categoriesTitle', for: ['owner', 'manager'] },
      { slug: 'fields', label: 'customerFields', for: ['owner', 'manager'] },
      { slug: 'labels', label: 'labels', for: ['owner', 'manager'] },
      { slug: 'rates', label: 'ratesTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupTeam',
    sections: [
      { slug: 'team', label: 'team', for: ['owner'] },
      { slug: 'teams', label: 'teams', for: ['owner'] },
      { slug: 'sharing', label: 'routingSettings', for: ['owner', 'manager'] },
      { slug: 'targets', label: 'setTargetsTitle', may: 'change_targets' },
      { slug: 'quality', label: 'guideTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'hours', label: 'escalationSettings', for: ['owner'] },
      { slug: 'shifts', label: 'shiftSettings', for: ['owner'] },
    ],
  },
  {
    label: 'conversations',
    sections: [
      { slug: 'channels', label: 'channelsTitle', for: ['owner'] },
      { slug: 'replies', label: 'manageReplies', for: ['owner'] },
      { slug: 'answers', label: 'answersTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'links', label: 'linksTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'library', label: 'libraryTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'comments', label: 'commentSettingsTitle', for: ['owner', 'manager'] },
      { slug: 'followups', label: 'autoFollowups', for: ['owner', 'manager'] },
      { slug: 'reminders', label: 'reminders', for: ['owner', 'manager'] },
      { slug: 'broadcasts', label: 'broadcasts', for: ['owner', 'manager'] },
      { slug: 'history', label: 'outreachHistory', for: ['owner', 'manager'] },
      { slug: 'costs', label: 'costsTitle', for: ['owner', 'manager'] },
      { slug: 'invoices', label: 'invoicesTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupWhatsapp',
    sections: [
      { slug: 'agent', label: 'agentTitle', for: ['owner', 'manager'] },
      { slug: 'agent-tests', label: 'agentTestTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupSystems',
    sections: [
      { slug: 'connections', label: 'connections', for: ['owner'] },
      { slug: 'ad-accounts', label: 'adTitle', for: ['owner'] },
      { slug: 'conversions', label: 'salesToMeta', for: ['owner'] },
      { slug: 'ai', label: 'aiTitle', for: ['owner', 'manager'] },
      { slug: 'accuracy', label: 'accuracyTitle', for: ['owner', 'manager'] },
      { slug: 'developers', label: 'devTitle', for: ['owner'] },
    ],
  },
  {
    label: 'groupAccount',
    sections: [
      { slug: 'plan', label: 'plan', for: ['owner'] },
      { slug: 'support', label: 'supportAccess', for: ['owner'] },
      { slug: 'activity', label: 'activityTitle', for: ['owner'] },
      { slug: 'views', label: 'viewsTitle', for: ['owner'] },
      { slug: 'data', label: 'dataTitle', for: ['owner'] },
    ],
  },
];

export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  const allowed = (section: Section) =>
    (section.for?.includes(active.role) ?? true) && (!section.may || can(active, section.may));
  const here = groups
    .flatMap(({ sections }) => sections)
    .find(({ slug }) => path === `/settings${slug && `/${slug}`}`);
  const open = groups.map((group) => ({ ...group, sections: group.sections.filter(allowed) }));
  // Someone who may open a handful of pages needs no headings to find them.
  const named = open.reduce((count, { sections }) => count + sections.length, 0) > 6;
  return (
    <div className={`settings ${here?.slug ? 'has-open' : ''}`}>
      <nav aria-label={t.settings}>
        {here && !here.slug && <strong className="settings-title phone-only">{t.settings}</strong>}
        {open.map(
          ({ label: group, sections }) =>
            sections.length > 0 && (
              <div key={group} role="group" aria-label={t[group]}>
                {named && <p aria-hidden="true">{t[group]}</p>}
                {sections.map(({ slug, label }) => (
                  <Link
                    key={slug}
                    // On a phone the menu stands above this page, so the way to it leads past the menu.
                    href={slug ? `/settings/${slug}` : '/settings#settings-page'}
                    aria-current={here?.slug === slug ? 'page' : undefined}
                  >
                    {t[label]}
                  </Link>
                ))}
              </div>
            ),
        )}
      </nav>
      <div className="stack" id="settings-page">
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
      <MorningEmail />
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
                ...(fields.has('reassign') && { reassign: true }),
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
        <p className="small muted">{t.replyTargetHelp}</p>
        <label className="toggle">
          <input name="reassign" type="checkbox" defaultChecked={!!policy.reassign} />
          {t.replyReassign}
        </label>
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
