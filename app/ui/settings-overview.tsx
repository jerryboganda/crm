'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SetupStep } from '../../src/setup';
import type { en } from '../language';
import { places } from './care';
import { Page } from './frame';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { type Section, settingsPath, troubleOf, useSettingsMenu } from './settings-menu';
import { openKinds } from './stages';
import { ThreadStroke } from './thread-line';
import { State, Tick } from './toolbar';

type Standing = 'ready' | 'missing' | 'skipped' | 'unused' | 'attention' | 'on' | 'off';
type Known = { fact?: ReactNode; standing?: Standing };
const looks: Record<Standing, { tone: 'good' | 'wait' | 'bad' | 'off'; label: keyof typeof en }> = {
  ready: { tone: 'good', label: 'settingsReady' },
  missing: { tone: 'wait', label: 'settingsMissing' },
  skipped: { tone: 'off', label: 'stepSkipped' },
  unused: { tone: 'off', label: 'settingsUnused' },
  attention: { tone: 'bad', label: 'settingsAttention' },
  on: { tone: 'good', label: 'settingsOn' },
  off: { tone: 'off', label: 'settingsOff' },
};
const steps: [SetupStep, keyof typeof en][] = [
  ['catalogue', 'stepCatalogue'],
  ['pipeline', 'stepPipeline'],
  ['channel', 'stepChannel'],
  ['team', 'stepTeam'],
  ['reply', 'stepReply'],
];

/** Only what the open business already told this browser. A page that nothing is known about is left out. */
function useKnown() {
  const t = useText();
  const { active, snapshot, flags } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { setup, care, products, attributes, stages, caseCategories, staff, invitations, teams } = snapshot;
  const some = (one: string, many: string, number: number) =>
    number === 1 ? one : fill(many, { count: count(number) });
  /** A step that was left out on purpose is not a gap. */
  const unless = (done: boolean, step?: SetupStep): Standing =>
    done ? 'ready' : step && setup?.skipped.includes(step) ? 'skipped' : 'missing';
  const used = (number: number): Known =>
    number
      ? { fact: fill(t.factCount, { count: count(number) }), standing: 'ready' }
      : { standing: 'unused' };
  const days = snapshot.escalationPolicy?.hours.length ?? 0;
  const known: Partial<Record<Section['slug'], Known | null>> = {
    '': {
      // The words say it all. "Off" beside "My preferences" would read as if the preferences were off.
      // Without a way back in by email no authenticator is offered, so its absence is no fact to tell.
      fact:
        (flags.emailRecovery || flags.links) &&
        (snapshot.rights.enrolled ? t.factAuthenticator : t.factNoAuthenticator),
    },
    workspace: { fact: <bdi>{`${active.currency} · ${active.time_zone}`}</bdi>, standing: 'ready' },
    look: { fact: active.logo_id && t.factLogo, standing: unless(!!active.logo_id) },
    alerts: care?.alerts && {
      fact: <bdi>{care.alerts.people.map(({ name }) => name).join(' · ')}</bdi>,
      standing: 'ready',
    },
    catalogue: {
      fact: products.length > 0 && some(t.factItem, t.factItems, products.length),
      standing: unless(products.length > 0, 'catalogue'),
    },
    attributes: used(attributes.length),
    stages: {
      fact: fill(t.factStages, {
        count: count(stages.filter(({ kind, hidden }) => openKinds.includes(kind) && !hidden).length),
      }),
      standing: setup ? unless(setup.pipeline, 'pipeline') : undefined,
    },
    cases: used(caseCategories.filter(({ hidden }) => !hidden).length),
    team: {
      fact: [
        some(t.factAlone, t.factPeople, staff.length),
        ...(invitations.length ? [fill(t.factInvited, { count: count(invitations.length) })] : []),
      ].join(' · '),
      standing: unless(staff.length > 1 || invitations.length > 0, 'team'),
    },
    teams: used(teams.length),
    sharing: snapshot.routing && { standing: snapshot.routing.autoAssign ? 'on' : 'off' },
    hours: {
      fact: days > 0 && some(t.factDayOpen, t.factDaysOpen, days),
      standing: unless(days > 0),
    },
    shifts: { standing: snapshot.attendancePolicy?.shifts ? 'on' : 'off' },
    // A practice conversation counts as a step done, and does not mean that a real channel is connected.
    channels: setup && !setup.channel ? { standing: unless(false, 'channel') } : null,
  };
  return (slug: Section['slug']): Known | null | undefined =>
    troubleOf(slug, care?.troubles)
      ? { fact: t[`trouble_${troubleOf(slug, care?.troubles)!}`], standing: 'attention' }
      : known[slug];
}

export function SettingsOverview() {
  const t = useText();
  const { groups } = useSettingsMenu();
  const known = useKnown();
  const rows = groups
    .map(({ label, sections }) => ({
      label,
      sections: sections.flatMap((section) => {
        const state = known(section.slug);
        return state ? [{ ...section, ...state }] : [];
      }),
    }))
    .filter(({ sections }) => sections.length > 0);
  const missing = rows.flatMap(({ sections }) => sections).filter(({ standing }) => standing === 'missing');
  return (
    <Page title={t.settingsOverview} note={t.settingsOverviewHelp}>
      <NextStep missing={missing} />
      {rows.map(({ label, sections }) => (
        <section className="panel overview-group" key={label} aria-labelledby={`overview-${label}`}>
          <h2 id={`overview-${label}`}>{t[label]}</h2>
          <ul className="lines">
            {sections.map(({ slug, icon, label: name, fact, standing }) => (
              <li key={slug}>
                <Link className="line overview-line" href={settingsPath(slug)}>
                  <Icon name={icon} />
                  <span className="overview-name">
                    <strong>{t[name]}</strong>
                    {fact && <span className="small muted">{fact}</span>}
                  </span>
                  {standing && <State tone={looks[standing].tone}>{t[looks[standing].label]}</State>}
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}

/** The one thing to do now: repair, go on with the setup, fill a gap, or nothing. */
function NextStep({ missing }: { missing: Section[] }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { setup, care } = snapshot;
  if (care?.troubles.length)
    return (
      <section className="panel setup-next is-wrong" aria-label={t.settingsAttention}>
        <ul className="lines">
          {care.troubles.map((code) => {
            const place = places[code];
            const open = place && (!place.owner || active.role === 'owner');
            return (
              <li className="line line-wraps" key={code}>
                <span className="next-words">
                  <span className="sign is-danger" aria-hidden="true">
                    <Icon name="alert" />
                  </span>
                  <span className="stack tight">
                    <strong className="next-title">{t[`trouble_${code}`]}</strong>
                    <span>{place?.owner && !open ? t.troubleOwner : t[`trouble_${code}_help`]}</span>
                  </span>
                </span>
                {open && (
                  <Link className="button primary" href={place.href}>
                    {t.alertsGo}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  const settled = ([step]: (typeof steps)[number]) =>
    !!setup && (setup[step] || setup.skipped.includes(step));
  const done = steps.filter(settled).length;
  if (setup && !setup.finished && done < steps.length)
    return (
      <section className="panel stack setup-next" aria-labelledby="next-step">
        <div className="panel-head">
          <div>
            <h2 id="next-step" className="next-title">
              {t.finishSetup}
            </h2>
            <p className="muted">
              {fill(t.setupProgress, { done: count(done), total: count(steps.length) })}
            </p>
          </div>
          <Link className="button primary" href="/setup">
            {t.settingsContinue}
          </Link>
        </div>
        <div className="threadline">
          <ThreadStroke reached={done / steps.length} />
        </div>
        <ol className="setup-steps" aria-label={t.settingsSteps}>
          {steps.map((step) => (
            <li key={step[0]}>
              <State tone={setup[step[0]] ? 'good' : 'off'}>
                {t[step[1]]}
                {!setup[step[0]] && settled(step) && ` · ${t.stepSkipped}`}
                {!settled(step) && <span className="sr-only"> · {t.stepLater}</span>}
              </State>
            </li>
          ))}
        </ol>
      </section>
    );
  if (missing.length)
    return (
      <section className="panel setup-next" aria-labelledby="next-step">
        <div className="panel-head">
          <div className="next-words">
            <span className="sign is-signal" aria-hidden="true">
              <Icon name={missing[0].icon} />
            </span>
            <div>
              <h2 id="next-step" className="next-title">
                {fill(t.settingsStillMissing, { count: count(missing.length) })}
              </h2>
              {missing.length > 1 && (
                <p className="muted">{missing.map(({ label }) => t[label]).join(' · ')}</p>
              )}
            </div>
          </div>
          <Link className="button primary" href={settingsPath(missing[0].slug)}>
            {fill(t.settingsSetUp, { page: t[missing[0].label] })}
          </Link>
        </div>
      </section>
    );
  return (
    <section className="panel setup-next next-words" aria-labelledby="next-step">
      <Tick size={44} />
      <h2 id="next-step" className="next-title">
        {t.settingsAllReady}
      </h2>
    </section>
  );
}
