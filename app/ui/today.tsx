'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import type { InboxRow, Queue } from '../../src/inbox';
import { BroadcastPrompt } from './broadcasts';
import { TroublePrompts } from './care';
import { CostPrompts } from './charges';
import { SilentDevice } from './device';
import { Page, Person } from './frame';
import { InvitedTo } from './invitations';
import { Availability, ForYou } from './notices';
import { PlanPrompt } from './plan';
import { fill, useText } from './preferences';
import { conversationLink, queueLabels, useInboxRows } from './queue';
import { Rolling } from './rolling';
import { Sales } from './sales';
import { useFormats, useWorkspace } from './session';
import { SetupPrompt } from './setup-guide';
import { Removals } from './removals';
import { ShiftPrompts } from './shift';
import { LinkNotices, SupportPrompt, useReadOnly } from './support';
import { ThreadLoader } from './thread-line';

const shownWaiting = 6;

export function Today() {
  const t = useText();
  const { active } = useWorkspace();
  const finance = active.role === 'finance';
  return (
    <Page
      title={t.today}
      note={finance ? t.financeToday : active.name}
      actions={!finance && <Availability />}
    >
      <InvitedTo />
      <LinkNotices />
      <Removals />
      <SupportPrompt />
      <BroadcastPrompt />
      <ShiftPrompts />
      <TroublePrompts />
      <PlanPrompt />
      <CostPrompts />
      <SetupPrompt />
      {finance ? (
        <>
          <ForYou />
          <Sales />
        </>
      ) : (
        <Work />
      )}
    </Page>
  );
}

function Work() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { counts, reviews, reminderAlerts, escalationAlerts } = snapshot;
  const { rows, failed, retry } = useInboxRows('unanswered');
  const [first, ...rest] = rows ?? [];
  const others = rest.slice(0, shownWaiting - 1);
  return (
    <div className="today">
      <div className="stack">
        {failed && (
          <div role="alert" className="stack tight">
            <p>{t.queueError}</p>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        )}
        {!rows && !failed && <ThreadLoader label={t.queueLoading} />}
        {rows && (first ? <NextUp row={first} /> : <CaughtUp />)}
        {others.length > 0 && (
          <section className="stack tight">
            <h2>{t.alsoWaiting}</h2>
            <ul className="lines">
              {others.map((row) => (
                <m.li layout="position" key={row.key}>
                  <Link
                    className="line"
                    href={conversationLink(row.conversation, 'unanswered')}
                    prefetch={false}
                  >
                    <Person id={row.conversation} name={row.name} travels />
                    <Waiting row={row} />
                  </Link>
                </m.li>
              ))}
            </ul>
            {(counts?.unanswered ?? 0) > shownWaiting && (
              <Link className="line-link" href="/inbox?queue=unanswered">
                {t.seeAllWaiting}
              </Link>
            )}
          </section>
        )}
        {active.role === 'agent' && <Sales />}
      </div>
      <div className="stack">
        <ForYou />
        <SilentDevice />
        {escalationAlerts && escalationAlerts.length > 0 && (
          <section className="panel stack tight" aria-label={t.escalationAlerts}>
            <h2>{t.escalationAlerts}</h2>
            <ul className="lines">
              {escalationAlerts.map(({ conversation_id, name, kind, alerted_at }) => (
                <li key={conversation_id}>
                  <Link className="line" href={conversationLink(conversation_id)}>
                    <span>
                      <strong>{name}</strong>
                      <br />
                      <span className="small muted">
                        {kind === 'escalation' ? t.managerEscalation : t.responseWarning} · {date(alerted_at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {reminderAlerts && reminderAlerts.length > 0 && (
          <section className="panel stack tight" aria-label={t.reminderAlerts}>
            <h2>{t.reminderAlerts}</h2>
            <ul className="lines">
              {reminderAlerts.map((row) => (
                <li key={row.id}>
                  <Link
                    className="line"
                    href={conversationLink(row.conversation_id, 'overdue', row.opportunity_id)}
                  >
                    <span>
                      <strong>
                        <bdi>{row.note}</bdi>
                      </strong>
                      <br />
                      <span className="small muted">{date(row.due_at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {counts && (
          <section className="stack tight" aria-label={t.workQueues}>
            <h2>{t.workQueues}</h2>
            <ul className="lines">
              {(Object.keys(queueLabels) as Queue[])
                .filter((name) => name !== 'all')
                .map((name) => (
                  <li key={name}>
                    <Link className="line" href={`/inbox?queue=${name}`}>
                      <span>{t[queueLabels[name]]}</span>
                      {name in counts && (
                        <span className="queue-count">
                          <Rolling value={counts[name as keyof typeof counts]} />
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              {snapshot.cases.count > 0 && (
                <li>
                  <Link className="line" href="/cases">
                    <span>
                      {t.cases}
                      {snapshot.cases.overdue > 0 && (
                        <>
                          <br />
                          <span className="small is-late">
                            {fill(t.casesLate, { count: count(snapshot.cases.overdue) })}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="queue-count">
                      <Rolling value={snapshot.cases.count} />
                    </span>
                  </Link>
                </li>
              )}
              {reviews > 0 && (
                <li>
                  <Link className="line" href="/review">
                    <span>{t.reviewTitle}</span>
                    <span className="queue-count">
                      <Rolling value={reviews} />
                    </span>
                  </Link>
                </li>
              )}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Waiting({ row }: { row: InboxRow }) {
  const t = useText();
  const { active } = useWorkspace();
  const { since } = useFormats(active.time_zone);
  return (
    <time className="wait small" dateTime={row.at}>
      {fill(t.waitingFor, { time: since(row.at) })}
    </time>
  );
}

function NextUp({ row }: { row: InboxRow }) {
  const t = useText();
  const readOnly = useReadOnly();
  return (
    <m.section
      key={row.key}
      className="next-up"
      aria-label={t.nextUp}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <h2>{t.nextUp}</h2>
      <Person id={row.conversation} name={row.name} travels />
      <p className="said" dir="auto">
        {row.detail}
      </p>
      <Waiting row={row} />
      <Link className="button" href={conversationLink(row.conversation, 'unanswered')}>
        {readOnly ? t.openConversation : fill(t.replyTo, { name: row.name })}
      </Link>
    </m.section>
  );
}

function CaughtUp() {
  const t = useText();
  return (
    <section className="next-up" aria-label={t.nextUp}>
      <p className="person">
        <strong>{t.caughtUp}</strong>
      </p>
      <p>{t.caughtUpHelp}</p>
      <Link className="button" href="/inbox">
        {t.openInbox}
      </Link>
    </section>
  );
}
