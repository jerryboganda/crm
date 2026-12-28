'use client';

import type { DealSource } from '../../src/deal-facts';
import type { ConversationRecord } from '../../src/records';
import type { NextStep } from '../../src/tasks';
import { shortDate } from './clock';
import { Fold } from './fold';
import { SourceForm, useSourceName, wayKnown } from './heard';
import { usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { usePersonName } from './tasks';

type Deal = ConversationRecord['opportunities'][number];

/** Where the customer came from, in a few words, or that nobody knows. */
export function SourceOf({ source }: { source: DealSource | null }) {
  const t = useText();
  const sourceName = useSourceName();
  if (!source) return <>{t.jUnknown}</>;
  return (
    <>
      <bdi>{sourceName(source.source)}</bdi>
      {source.campaign && (
        <>
          {' · '}
          <bdi>{source.campaign}</bdi>
        </>
      )}
    </>
  );
}

/** What happens next and when, or that nobody planned anything. `listed` where the follow-up itself is shown too. */
export function NextOf({
  next,
  listed,
  row,
}: {
  next: NextStep | null;
  listed?: boolean;
  /** In a row of many: a short date, and who does it only when that is not the owner the row already names. */
  row?: { owner: string | null };
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { locale } = usePreferences();
  const { date } = useFormats(active.time_zone);
  if (!next) return <>{t.noFollowup}</>;
  const time = (
    <time dateTime={next.due} title={row && date(next.due)}>
      {row ? shortDate(next.due, active.time_zone, locale) : date(next.due)}
    </time>
  );
  if (listed) return time;
  return (
    <>
      {time}
      {next.note && (
        <>
          {' · '}
          <bdi>{next.note}</bdi>
        </>
      )}
      {(!row || next.owner !== row.owner) && (
        <>
          {' · '}
          <bdi>{next.owner ?? t.nobody}</bdi>
        </>
      )}
    </>
  );
}

/** Whose opportunity it is, where it came from and what happens next. */
export function DealFacts({ deal, open, listed }: { deal: Deal; open: boolean; listed?: boolean }) {
  const t = useText();
  return (
    <dl className="facts">
      <div className="contents">
        <dt>{t.dealOwner}</dt>
        <dd className={deal.owner ? undefined : 'unowned'}>
          <bdi>{deal.owner?.name ?? t.nobody}</bdi>
        </dd>
      </div>
      <div className="contents">
        <dt>{t.repSource}</dt>
        <dd>
          <SourceOf source={deal.source} />
          {deal.source && (
            <>
              <br />
              <span className="small muted">{t[wayKnown[deal.source.evidence]]}</span>
            </>
          )}
        </dd>
      </div>
      {open && (
        <div className="contents">
          <dt>{t.dealNext}</dt>
          <dd>
            <NextOf next={deal.next} listed={listed} />
          </dd>
        </div>
      )}
    </dl>
  );
}

/** What staff may put right: the source, and for an owner or a manager also whose it is. */
export function DealCorrections({ deal, helpers, name }: { deal: Deal; helpers: string[]; name: string }) {
  const t = useText();
  const { active, snapshot, busy, submit, write } = useWorkspace();
  const nameOf = usePersonName();
  const supervises = active.role === 'owner' || active.role === 'manager';
  const others = snapshot.colleagues.filter(
    ({ user_id }) => helpers.includes(user_id) && user_id !== deal.owner?.id,
  );
  return (
    <>
      {supervises && others.length > 0 && (
        <Fold key={`owner:${deal.owner?.id}`} icon="user" label={t.dealGive} name={name}>
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) =>
                write({
                  action: 'deal-owner',
                  opportunity: deal.id,
                  to: fields.get('to'),
                  reason: fields.get('reason'),
                }),
              )
            }
          >
            <label>
              {t.dealGiveTo}
              <select name="to" required defaultValue="">
                <option value="">{t.chooseColleague}</option>
                {others.map((person) => (
                  <option key={person.user_id} value={person.user_id}>
                    {nameOf(person)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.dealGiveWhy}
              <input name="reason" required maxLength={400} dir="auto" aria-describedby={`give:${deal.id}`} />
            </label>
            <p className="hint" id={`give:${deal.id}`}>
              {t.dealGiveHelp}
            </p>
            <button className="quiet" disabled={busy}>
              {t.dealGive}
            </button>
          </form>
        </Fold>
      )}
      <Fold
        key={`source:${deal.source?.source}:${deal.source?.campaign}`}
        icon="edit"
        label={t.dealSourceFix}
        name={name}
      >
        <SourceForm conversation={deal.conversation_id} opportunity={deal.id} />
      </Fold>
    </>
  );
}
