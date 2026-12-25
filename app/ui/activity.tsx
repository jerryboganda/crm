'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Did, Entry, Topic } from '../../src/activity';
import type { en } from '../language';
import { useList } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useWorkspace } from './session';
import { rights } from './team-access';
import { ThreadLoader } from './thread-line';

const topicNames: Record<Topic, keyof typeof en> = {
  access: 'topicAccess',
  people: 'topicPeople',
  customers: 'topicCustomers',
  sales: 'topicSales',
  automatic: 'topicAutomatic',
  settings: 'topicSettings',
};
const makers: Record<Exclude<Entry['by'], 'person'>, keyof typeof en> = {
  support: 'bySupport',
  website: 'byWebsite',
  program: 'byProgram',
  service: 'byService',
};

/** Who had the chat and who has it now, and the same for its team when that changed. */
function Change({ change: { from, to, team, sale } }: { change: NonNullable<Entry['change']> }) {
  const t = useText();
  const nobody = sale ? t.repNobody : t.sharedQueue;
  const line = (from: string, to: string) => fill(t.changedHands, { from, to });
  return (
    <span className="small muted">
      {from !== to && (
        <>
          <br />
          {line(from ?? nobody, to ?? nobody)}
        </>
      )}
      {team && (
        <>
          <br />
          {`${t.assignedTeam}: ${line(team.from ?? t.noTeam, team.to ?? t.noTeam)}`}
        </>
      )}
    </span>
  );
}

/** What a member may see and do since that change. */
function Since({ now }: { now: NonNullable<Entry['now']> }) {
  const t = useText();
  const { locale } = usePreferences();
  const may = rights.filter(({ permission }) => now.permissions?.split(', ').includes(permission));
  const lines = [
    now.role === 'manager' && `${t.managerAccess}: ${now.scope === 'teams' ? t.ownTeams : t.wholeWorkspace}`,
    now.teams !== undefined && `${t.teams}: ${now.teams || t.noTeam}`,
    now.permissions !== undefined &&
      `${t.staffMayAlso}: ${new Intl.ListFormat(locale).format(may.map(({ label }) => t[label])) || t.mayNothing}`,
  ].filter((line) => line !== false);
  return lines.map((line) => (
    <span className="small muted" key={line}>
      <br />
      <bdi>{line}</bdi>
    </span>
  ));
}

export function Activity() {
  const t = useText();
  const { active } = useWorkspace();
  const { locale } = usePreferences();
  const [topic, setTopic] = useState<Topic | ''>('');
  const [person, setPerson] = useState('');
  const query = new URLSearchParams();
  if (topic) query.set('topic', topic);
  if (person) query.set('person', person);
  const { page, rows, more, busy, failed, retry, showMore } = useList<
    Entry,
    { people: { id: string; name: string }[] }
  >(`/api/activity?${query}`);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: active.time_zone });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  const days: { name: string; entries: Entry[] }[] = [];
  for (const entry of rows ?? []) {
    const name = day.format(new Date(entry.at));
    if (days.at(-1)?.name === name) days.at(-1)!.entries.push(entry);
    else days.push({ name, entries: [entry] });
  }
  const people = page?.people ?? [];
  return (
    <Page title={t.activityTitle} note={t.activityHelp}>
      <div className="fields">
        <label>
          {t.activityTopic}
          <select value={topic} onChange={(event) => setTopic(event.target.value as Topic | '')}>
            <option value="">{t.activityAll}</option>
            {(Object.keys(topicNames) as Topic[]).map((name) => (
              <option key={name} value={name}>
                {t[topicNames[name]]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.activityPerson}
          <select value={person} onChange={(event) => setPerson(event.target.value)}>
            <option value="">{t.anyone}</option>
            {people.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.activityError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {rows?.length === 0 && <p className="muted">{t.activityNone}</p>}
      {days.map(({ name, entries }) => (
        <section className="section" key={name}>
          <h2>{name}</h2>
          <ul className="lines">
            {entries.map((entry) => (
              <li className="line" key={entry.id}>
                <span>
                  <strong>{entry.did ? t[`did_${entry.did}` as `did_${Did}`] : t.did_other}</strong>
                  <br />
                  <span className="small muted">
                    <bdi>{entry.by === 'person' ? entry.person : t[makers[entry.by]]}</bdi>
                    {entry.about && (
                      <>
                        {' · '}
                        <bdi>{fill(t.activityAbout, { name: entry.about })}</bdi>
                      </>
                    )}
                    {entry.link && (
                      <>
                        {' · '}
                        <Link
                          href={
                            entry.link.customer
                              ? `/customers/${entry.link.customer}`
                              : conversationLink(entry.link.chat!)
                          }
                        >
                          {entry.link.customer ? t.activityCustomer : t.activityChat}
                        </Link>
                      </>
                    )}
                    {entry.reason && (
                      <>
                        <br />
                        {fill(t.activityReason, { reason: entry.reason })}
                      </>
                    )}
                  </span>
                  {entry.change && <Change change={entry.change} />}
                  {entry.role && (
                    <span className="small muted">
                      <br />
                      {fill(t.changedHands, { from: t[entry.role.from], to: t[entry.role.to] })}
                    </span>
                  )}
                  {entry.now && <Since now={entry.now} />}
                </span>
                <time className="small muted" dateTime={entry.at}>
                  {time.format(new Date(entry.at))}
                </time>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {more && (
        <div>
          <button className="quiet" disabled={busy} onClick={() => void showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </Page>
  );
}
