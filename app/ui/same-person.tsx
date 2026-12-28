'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useId, useState } from 'react';
import type { Comparison, Match, Matches, MatchPair, MatchReason, Side } from '../../src/merges';
import type { Contact } from '../../src/records';
import type { en } from '../language';
import { zoneName } from './clock';
import { useNames } from './contact';
import { useFieldWords } from './custom-fields';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { LabelChips } from './labels';
import { LoadFault } from './load-fault';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { State } from './toolbar';

const reasonIcons = { phone: 'phone', email: 'mail', account: 'link' } as const;
const compared = (one: string, other: string) => `/customers/${one}/compare/${other}`;

/** Says in words what two profiles share. `one` is the profile that the reason speaks from. */
function useReason() {
  const t = useText();
  return (reason: MatchReason, one: string, other: string) => {
    if (reason.kind === 'account') return fill(t.sameAccount, { name: reason.verified ? one : other });
    const values = { value: reason.value ?? '', other: reason.other ?? '' };
    const shared =
      reason.kind === 'email'
        ? fill(t.sameEmail, values)
        : fill(reason.value === reason.other ? t.samePhone : t.samePhoneWritten, values);
    return `${shared} ${
      reason.verified && reason.otherVerified
        ? t.verifiedBoth
        : fill(t.verifiedOn, { name: reason.verified ? one : other })
    }`;
  };
}

export const useMatches = (contact: string) => useRecord<Matches>(`/api/contacts/${contact}/matches`);

export function SamePerson({ contact }: { contact: Contact }) {
  return <SameProfiles contact={contact} same={useMatches(contact.id)} />;
}

/** Other profiles that may be this customer, those that are not, and the merges that can still be taken apart. */
export function SameProfiles({ contact, same }: { contact: Contact; same: ReturnType<typeof useMatches> }) {
  const t = useText();
  const heading = useId();
  const say = useReason();
  const readOnly = useReadOnly();
  const { active, busy, run, post, refresh, notify, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { value, error, retry } = same;
  if (error === 'failed' && !value)
    return (
      <section aria-labelledby={heading}>
        <h3 id={heading}>{t.samePerson}</h3>
        <p role="alert">{t.samePersonError}</p>
        <div>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      </section>
    );
  if (!value || !(value.matches.length + value.apart.length + value.merges.length)) return null;
  const act = (action: object, done: 'mergeUndone' | 'saved') =>
    void run(async () => {
      await post(`/api/contacts/${contact.id}/matches`, action);
      await refresh();
      notify(done);
    });
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading} className={value.matches.length ? 'asks' : undefined}>
        {value.matches.length > 0 && <Icon name="join" size={20} />}
        {value.matches.length ? t.maybeSamePerson : t.samePerson}
      </h3>
      {value.matches.length > 0 && (
        <ul className="lines">
          {value.matches.map((match: Match) => (
            <li key={match.id} className="line line-wraps">
              <span className="stack tight">
                <strong>
                  <bdi>{match.name}</bdi>
                </strong>
                {match.reasons.map((reason) => (
                  <span key={`${reason.kind}${reason.value}${reason.other}`} className="small muted">
                    {say(reason, contact.name, match.name)}
                  </span>
                ))}
              </span>
              <Link className="button quiet" href={compared(contact.id, match.id)}>
                {t.compareProfiles}
                <span className="sr-only"> {match.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {value.merges.length > 0 && (
        <div className="stack tight">
          <h4>{t.mergedProfiles}</h4>
          <ul className="lines">
            {value.merges.map((merge) => (
              <li key={merge.id} className="line line-wraps">
                <span className="stack tight">
                  <strong>
                    <bdi>{merge.name}</bdi>
                  </strong>
                  <span className="small muted">
                    {fill(t.mergedBy, { name: merge.by, date: date(merge.at) })}
                  </span>
                </span>
                {!readOnly && merge.last && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.undoMerge}: ${merge.name}`}
                    onClick={() =>
                      void ask({
                        title: fill(t.undoMergeTitle, { name: merge.name }),
                        detail: t.undoMergeHelp,
                        confirm: t.undoMerge,
                      }).then((agreed) => agreed && act({ action: 'undo', merge: merge.id }, 'mergeUndone'))
                    }
                  >
                    <Icon name="undo" size={20} />
                    {t.undoMerge}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {value.merges.length > 1 && <p className="small muted">{t.undoMergeOrder}</p>}
        </div>
      )}
      {value.apart.length > 0 && (
        <details>
          <summary>{t.notSamePeople}</summary>
          <ul className="lines">
            {value.apart.map((other) => (
              <li key={other.id} className="line line-wraps">
                <Link href={`/customers/${other.id}`} dir="auto">
                  {other.name}
                </Link>
                {!readOnly && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.suggestPairAgain}: ${other.name}`}
                    onClick={() => act({ action: 'again', other: other.id }, 'saved')}
                  >
                    {t.suggestPairAgain}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Every suggestion in the business that this person can open, above the list of customers. */
export function SamePeople() {
  const t = useText();
  const say = useReason();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value } = useRecord<{ rows: MatchPair[]; more: boolean }>('/api/contacts/matches');
  if (!value?.rows.length) return null;
  return (
    <details className="same-people">
      <summary>
        <span className="sign is-signal">
          <Icon name="join" />
        </span>
        <span>
          {t.maybeSamePerson} ({count(value.rows.length)}
          {value.more && '+'})
        </span>
      </summary>
      <ul className="lines">
        {value.rows.map((match) => (
          <li key={`${match.with.id}${match.id}`} className="line line-wraps">
            <span className="stack tight">
              <strong>
                <bdi>{match.with.name}</bdi> · <bdi>{match.name}</bdi>
              </strong>
              {match.reasons.map((reason) => (
                <span key={`${reason.kind}${reason.value}${reason.other}`} className="small muted">
                  {say(reason, match.with.name, match.name)}
                </span>
              ))}
            </span>
            <Link className="button quiet" href={compared(match.with.id, match.id)}>
              {t.compareProfiles}
              <span className="sr-only">
                {' '}
                {match.with.name}, {match.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {value.more && <p className="small muted">{t.moreSamePeople}</p>}
    </details>
  );
}

const ownNames = {
  name: 'name',
  country: 'country',
  language: 'preferredLanguage',
  time_zone: 'customerZone',
} as const satisfies Record<string, keyof typeof en>;

export function ComparePeople({ id, other }: { id: string; other: string }) {
  const t = useText();
  /** Once decided there is nothing left to compare, and asking again would only say so. */
  const [decided, setDecided] = useState(false);
  return (
    <Page title={t.compareTitle} back={{ href: `/customers/${id}`, label: t.backToCustomer }}>
      {decided ? (
        <div className="panel">
          <Skeleton rows={4} label={t.loading} />
        </div>
      ) : (
        <Sides id={id} other={other} onDecided={() => setDecided(true)} />
      )}
    </Page>
  );
}

function Sides({ id, other, onDecided }: { id: string; other: string; onDecided: () => void }) {
  const t = useText();
  const { value, error, retry } = useRecord<Comparison>(`/api/contacts/${id}/matches?with=${other}`);
  return (
    <>
      {error === 'missing' && (
        <div role="alert">
          <Empty icon="users" title={t.compareGone} />
        </div>
      )}
      {error === 'failed' && <LoadFault label={t.recordError} onRetry={retry} />}
      {!value && !error && (
        <div className="panel">
          <Skeleton rows={6} label={t.loading} />
        </div>
      )}
      {value && error !== 'missing' && (
        // A fresh copy with other values empties the choices, because they were made about the old ones.
        <Decision
          key={`${value.kept.updated_at}${value.merged.updated_at}`}
          value={value}
          onDecided={onDecided}
        />
      )}
    </>
  );
}

type Line = { id: string; name: string; kept: ReactNode; merged: ReactNode };

function Decision({ value, onDecided }: { value: Comparison; onDecided: () => void }) {
  const t = useText();
  const router = useRouter();
  const prefix = useId();
  const say = useReason();
  const { locale } = usePreferences();
  const names = useNames();
  const words = useFieldWords();
  const channelName = useChannelName();
  const readOnly = useReadOnly();
  const { active, busy, submit, run, post, refresh, notify } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const { kept, merged, reasons, differences } = value;
  const path = `/api/contacts/${kept.id}/matches`;
  const [left, setLeft] = useState(differences.length);

  const show = (key: string, one: string | number) =>
    key === 'country'
      ? names.country(String(one))
      : key === 'language'
        ? names.language(String(one))
        : key === 'time_zone'
          ? zoneName(String(one), locale)
          : String(one);
  const conflicts = differences.map(({ key, field, ...both }) => ({
    key,
    name: field ? words.name(field) : t[ownNames[key as keyof typeof ownNames]],
    sides: ([kept, merged] as const).map((side, index) => {
      const own = index ? both.merged : both.kept;
      return { id: side.id, text: field ? words.show(field, own!) : show(key, own!) };
    }),
  }));
  const differs = new Set(differences.map(({ key }) => key));
  const list = (items: string[]) =>
    items.length ? (
      <span className="stack tight">
        {items.map((item) => (
          <span key={item}>
            <bdi>{item}</bdi>
          </span>
        ))}
      </span>
    ) : null;
  const line = (id: string, name: string, of: (side: Side) => ReactNode): Line => ({
    id,
    name,
    kept: of(kept),
    merged: of(merged),
  });
  const lines = [
    ...(['name', 'country', 'language', 'time_zone'] as const)
      .filter((key) => !differs.has(key))
      .map((key) => line(key, t[ownNames[key]], (side) => side[key] && show(key, side[key]))),
    line('points', t.contactPoints, (side) =>
      side.identities.length ? (
        <span className="stack tight">
          {side.identities.map((one) => (
            <span key={one.id}>
              <bdi dir="ltr">{one.value}</bdi>{' '}
              <span className="small muted">{one.verified ? t.verified : t.unverified}</span>
            </span>
          ))}
        </span>
      ) : null,
    ),
    ...kept.fields
      .filter((field) => !differs.has(field.id))
      .map((field) =>
        line(field.id, words.name(field), (side) => {
          const own = side.fields.find((one) => one.id === field.id)?.value ?? null;
          return own === null ? null : words.show(field, own);
        }),
      ),
    line('interests', t.interests, (side) => list(side.interests)),
    line('labels', t.labels, (side) => (side.labels.length ? <LabelChips labels={side.labels} /> : null)),
    line('since', t.customerSince, (side) => date(side.created_at)),
    line('chats', t.conversations, (side) =>
      side.chats ? (
        <span className="stack tight">
          <span>{count(side.chats)}</span>
          <span className="small muted">
            {[...new Set(side.conversations.map(({ channel }) => channelName(channel)))].join(' · ')}
          </span>
        </span>
      ) : null,
    ),
    line('deals', t.offers, (side) => side.deals && count(side.deals)),
    line('orders', t.paidOrders, (side) => side.orders && count(side.orders)),
    line('tasks', t.openTasks, (side) => side.tasks && count(side.tasks)),
    line('accounts', t.linkedAccounts, (side) =>
      list(side.accounts.map((hint) => hint ?? t.customerAccount)),
    ),
  ].filter((one) => one.kept || one.merged);

  return (
    <form
      className="stack two-sides"
      onChange={(event) => {
        const chosen = new FormData(event.currentTarget);
        setLeft(differences.filter(({ key }) => !chosen.get(`choice:${key}`)).length);
      }}
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await post(path, {
            action: 'merge',
            other: merged.id,
            revisions: { [kept.id]: kept.updated_at, [merged.id]: merged.updated_at },
            choices: Object.fromEntries(differences.map(({ key }) => [key, fields.get(`choice:${key}`)])),
          });
          onDecided();
          router.replace(`/customers/${kept.id}`);
          await refresh();
          notify('peopleMerged');
        })
      }
    >
      <div className="panel why-same">
        <h2>{t.whySuggested}</h2>
        <ul>
          {reasons.map((reason) => (
            <li key={`${reason.kind}${reason.value}${reason.other}`}>
              <Icon name={reasonIcons[reason.kind]} size={20} />
              <span>{say(reason, kept.name, merged.name)}</span>
            </li>
          ))}
        </ul>
        <p className="small muted">{t.namesProveNothing}</p>
      </div>
      <div className="panel">
        <table>
          <caption>{conflicts.length ? t.chooseDifferences : t.nothingDiffers}</caption>
          <thead>
            <tr>
              {[kept, merged].map((side) => (
                <th scope="col" key={side.id}>
                  <span className="avatar" aria-hidden="true">
                    {initials(side.name)}
                  </span>
                  <strong>
                    <bdi>{side.name}</bdi>
                  </strong>
                  <br />
                  <span className="small muted">{side === kept ? t.profileStays : t.profileJoins}</span>
                </th>
              ))}
            </tr>
          </thead>
          {conflicts.map(({ key, name, sides }) => (
            <tbody key={key}>
              <tr>
                <th scope="rowgroup" colSpan={2} id={`${prefix}${key}`}>
                  <bdi>{name}</bdi>
                </th>
              </tr>
              <tr>
                {sides.map((side, index) => (
                  <td key={side.id} className={readOnly ? undefined : 'pick'}>
                    {readOnly ? (
                      <bdi>{side.text}</bdi>
                    ) : (
                      <label className="choice">
                        <input
                          type="radio"
                          name={`choice:${key}`}
                          value={side.id}
                          required
                          aria-labelledby={`${prefix}${key} ${prefix}${key}${index}`}
                        />
                        <bdi id={`${prefix}${key}${index}`}>{side.text}</bdi>
                      </label>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          ))}
          {conflicts.length > 0 && lines.length > 0 && (
            <tbody>
              <tr>
                <th scope="rowgroup" colSpan={2} className="keep-rest">
                  {t.keepRest}
                </th>
              </tr>
            </tbody>
          )}
          {lines.map((one) => (
            <tbody key={one.id}>
              <tr>
                <th scope="rowgroup" colSpan={2}>
                  <bdi>{one.name}</bdi>
                </th>
              </tr>
              <tr>
                {[one.kept, one.merged].map((cell, index) => (
                  <td key={index}>{cell || <span className="muted">{t.notStated}</span>}</td>
                ))}
              </tr>
            </tbody>
          ))}
        </table>
      </div>
      {!readOnly && (
        <>
          <p>{fill(t.mergeMeans, { name: kept.name })}</p>
          <div className="foot-bar">
            {differences.length > 0 && (
              <p role="status" className="small">
                <State tone={left ? 'wait' : 'good'}>
                  {left ? fill(t.choicesLeft, { count: count(left) }) : t.choicesDone}
                </State>
              </p>
            )}
            <Save>{t.mergeProfiles}</Save>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await post(path, { action: 'apart', other: merged.id });
                  onDecided();
                  router.replace(`/customers/${kept.id}`);
                  await refresh();
                  notify('keptApart');
                })
              }
            >
              {t.notSamePerson}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
