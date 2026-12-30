'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import type { InboxRow, Queue } from '../../src/inbox';
import type { Lesson } from '../../src/learning/catalogue';
import type { Reason } from '../../src/urgency';
import type { en } from '../language';
import { BroadcastPrompt } from './broadcasts';
import { TroublePrompts } from './care';
import { CostPrompt, InvoicePrompt } from './charges';
import { SilentDevice } from './device';
import { Skeleton } from './empty';
import { Fold } from './fold';
import { Page, Person } from './frame';
import { Icon } from './icons';
import { InvitedTo } from './invitations';
import { useHost } from './learn/host';
import { titleOf, useLearning, whyOf } from './learn/progress';
import { Recall } from './learn/recall';
import { Welcome } from './learn/welcome';
import { Prompt } from './prompt';
import { LoadFault } from './load-fault';
import { Availability, ForYou, useForYou } from './notices';
import { serverNow } from './now';
import { PlanPrompt } from './plan';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { conversationLink, queueLabels, useInboxRows } from './queue';
import { Rolling } from './rolling';
import { Sales } from './sales';
import { useFormats, useWorkspace } from './session';
import { SetupPrompt } from './setup-guide';
import { Removals } from './removals';
import { ForgottenPrompt, TeamShiftsPrompt } from './shift';
import { LinkNotices, SupportPrompt, useReadOnly } from './support';
import { ThreadStroke } from './thread-line';
import { useEachMinute } from './time-left';

const shownWaiting = 6;
const shownLater = 4;

export function Today() {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const finance = active.role === 'finance';
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: active.time_zone });
  return (
    <Page
      title={t.today}
      note={finance ? t.financeToday : day.format(serverNow())}
      actions={!finance && <Availability />}
    >
      <Stopping />
      {finance ? <Books /> : <Work />}
      <Welcome />
    </Page>
  );
}

/** What keeps the business from working. It stands above the work and is never folded away. */
function Stopping() {
  const t = useText();
  const { removals, care, attendance, plan, spending } = useWorkspace().snapshot;
  if (!removals?.length && !care?.troubles.length && !attendance?.forgotten && !plan && !spending?.level)
    return null;
  return (
    <div className="panel prompts is-stopping" role="group" aria-label={t.promptsStop}>
      <h2>{t.promptsStop}</h2>
      <div className="prompt-rows">
        <Removals />
        <TroublePrompts />
        <ForgottenPrompt />
        <PlanPrompt />
        <CostPrompt />
      </div>
    </div>
  );
}

/** What can wait until the customers have their replies, the most pressing first. */
function useLater() {
  const lesson = useLessonPrompt();
  const { support, invited, linkNotices, broadcasts, attendance, spending, setup } = useWorkspace().snapshot;
  return [
    !!support?.requests && <SupportPrompt key="support" />,
    !!invited.length && <InvitedTo key="invited" />,
    !!linkNotices?.length && <LinkNotices key="links" />,
    !!broadcasts && <BroadcastPrompt key="broadcasts" />,
    !!attendance && attendance.toDecide + attendance.leftOpen > 0 && <TeamShiftsPrompt key="shifts" />,
    !!spending?.invoice && <InvoicePrompt key="invoice" />,
    !!setup && !setup.finished && <SetupPrompt key="setup" />,
    lesson,
  ].filter(Boolean);
}

/**
 * One row about lessons: what a lead asked for, then what came with a new right, then the next one of the path. The
 * last can be hidden for good. Learn keeps the lessons.
 */
function useLessonPrompt() {
  const t = useText();
  const { wished, fresh, path, next, marked } = useLearning();
  const { setup } = useWorkspace().snapshot;
  const { keeps } = useHost();
  if (!keeps && next)
    return (
      <Prompt key="visit" href={`/learn/${next.id}`} icon="learn" title={t[titleOf(next.id)]}>
        <span>{t[whyOf(next.id)]}</span>
      </Prompt>
    );
  if (wished.length) {
    const [{ lesson, by }] = wished;
    const title = fill(t.learnRowSuggested, { name: by, lesson: t[titleOf(lesson.id)] });
    return (
      <Prompt key="wished" href={`/learn/${lesson.id}`} icon="learn" title={title}>
        <span>{t[whyOf(lesson.id)]}</span>
      </Prompt>
    );
  }
  if (fresh.length)
    return (
      <Prompt
        key="fresh"
        href="/learn"
        icon="learn"
        title={fill(t.learnRowFresh, { lesson: t[titleOf(fresh[0].id)] })}
      >
        <span>{t.learnFreshNote}</span>
      </Prompt>
    );
  // The setup guide has its own row, and each of its steps leads to its lesson.
  if (setup && !setup.finished) return null;
  // The months after are for Learn itself, so the row ends with the first week.
  const early = next && (path.day.includes(next) || path.week.includes(next));
  return early && !marked('rest') && <LessonPrompt key="learn" lesson={next} />;
}

function LessonPrompt({ lesson: { id } }: { lesson: Lesson }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const { save } = useLearning();
  return (
    <div className="learn-prompt">
      <Prompt href={`/learn/${id}`} icon="learn" title={fill(t.learnRow, { name: t[titleOf(id)] })}>
        <span>{t[whyOf(id)]}</span>
      </Prompt>
      <button
        className="icon-button"
        aria-label={t.learnHide}
        title={t.learnHide}
        disabled={busy}
        onClick={() => void run(() => save({ action: 'mark', mark: 'rest' }))}
      >
        <Icon name="close" size={20} />
      </button>
    </div>
  );
}

function Later() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [all, setAll] = useState(false);
  const rows = useLater();
  if (!rows.length) return null;
  const fits = rows.length <= shownLater;
  const shown = fits ? rows : rows.slice(0, shownLater - 1);
  return (
    <div className="panel prompts today-later" role="group" aria-label={t.promptsLater}>
      <h2>{t.promptsLater}</h2>
      <div className="prompt-rows">{shown}</div>
      {!fits && (
        <Fold
          look="text"
          label={fill(t.promptsMore, { count: count(rows.length) })}
          open={all}
          onToggle={setAll}
        >
          <div className="prompt-rows">{rows.slice(shownLater - 1)}</div>
        </Fold>
      )}
    </div>
  );
}

function Books() {
  const beside = useBeside();
  return (
    <div className="today">
      {beside && <div className="today-side stack">{beside}</div>}
      <Later />
      <div className="today-rest stack">
        <Sales />
      </div>
    </div>
  );
}

/** What was addressed to this person, or nothing, so the next customer can take the whole line. */
function useBeside() {
  const { reminderAlerts, escalationAlerts } = useWorkspace().snapshot;
  const notices = useForYou();
  const alerts = !!reminderAlerts?.length || !!escalationAlerts?.length;
  if (!notices.length && !alerts) return null;
  return (
    <>
      <ForYou />
      {alerts && <Alerts />}
    </>
  );
}

function Work() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { rows, failed, retry } = useInboxRows('unanswered');
  const [first, ...rest] = rows ?? [];
  const others = rest.slice(0, shownWaiting - 1);
  const beside = useBeside();
  useEachMinute();
  return (
    <div className={`today ${beside ? 'has-side' : ''}`}>
      <div className="today-next stack">
        {failed && <LoadFault label={t.queueError} onRetry={retry} />}
        {!rows && !failed && <Skeleton rows={4} label={t.queueLoading} />}
        {rows && (
          <AnimatePresence mode="wait" initial={false}>
            {first ? <NextUp key={first.key} row={first} /> : <CaughtUp key="none" />}
          </AnimatePresence>
        )}
        {rows && !first && <Recall />}
      </div>
      {beside && <div className="today-side stack">{beside}</div>}
      <div className="today-rest stack">
        {others.length > 0 && (
          <section className="panel stack tight">
            <h2>{t.alsoWaiting}</h2>
            <ul className="lines">
              <AnimatePresence initial={false}>
                {others.map((row) => (
                  <m.li layout="position" key={row.key} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
                    <Link
                      className="line also-waits"
                      href={conversationLink(row.conversation, 'unanswered')}
                      prefetch={false}
                    >
                      <Person id={row.conversation} name={row.name} travels />
                      <span className="clipped small muted" dir="auto">
                        {row.detail}
                      </span>
                      <Waiting row={row} />
                    </Link>
                  </m.li>
                ))}
              </AnimatePresence>
            </ul>
            {(snapshot.counts?.unanswered ?? 0) > shownWaiting && (
              <Link className="line-link" href="/inbox?queue=unanswered">
                {t.seeAllWaiting}
              </Link>
            )}
          </section>
        )}
        <Queues />
        {active.role === 'agent' && <Sales />}
      </div>
      <Later />
      <SilentDevice />
    </div>
  );
}

/** Work that went past its time. Each list keeps its rows until the work is done. */
function Alerts() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { reminderAlerts, escalationAlerts } = snapshot;
  return (
    <div className="panel stack">
      {!!escalationAlerts?.length && (
        <section className="stack tight" aria-label={t.escalationAlerts}>
          <h2>{t.escalationAlerts}</h2>
          <ul className="lines">
            {escalationAlerts.map(({ conversation_id, name, kind, alerted_at }) => (
              <li key={conversation_id}>
                <Link className="line" href={conversationLink(conversation_id)}>
                  <span>
                    <strong>
                      <bdi>{name}</bdi>
                    </strong>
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
      {!!reminderAlerts?.length && (
        <section className="stack tight" aria-label={t.reminderAlerts}>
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
    </div>
  );
}

const queues: { name: keyof typeof en; of: Queue[] }[] = [
  { name: 'queuesReplies', of: ['unanswered', 'late', 'unassigned', 'mine', 'new', 'leads'] },
  { name: 'queuesFollowups', of: ['overdue', 'due', 'scheduled'] },
  { name: 'queuesMoney', of: ['awaiting'] },
];
const pressing: Queue[] = ['late', 'overdue'];

/** Every list of work with its number. A list with nothing in it stays quiet, and what is late says so. */
function Queues() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { counts, cases, reviews } = snapshot;
  if (!counts) return null;
  return (
    <section className="panel stack" aria-label={t.workQueues}>
      <h2>{t.workQueues}</h2>
      <div className="queues">
        {queues.map(({ name, of }) => (
          <div key={name}>
            <h3>{t[name]}</h3>
            <ul className="lines">
              {of.map((queue) => (
                <QueueRow
                  key={queue}
                  href={`/inbox?queue=${queue}`}
                  count={queue in counts ? counts[queue as keyof typeof counts] : undefined}
                  late={pressing.includes(queue)}
                >
                  {t[queueLabels[queue]]}
                </QueueRow>
              ))}
              {name === 'queuesMoney' && cases.count > 0 && (
                <QueueRow href="/cases" count={cases.count}>
                  {t.cases}
                  {cases.overdue > 0 && (
                    <>
                      <br />
                      <span className="small is-late">
                        {fill(t.casesLate, { count: count(cases.overdue) })}
                      </span>
                    </>
                  )}
                </QueueRow>
              )}
              {name === 'queuesMoney' && reviews > 0 && (
                <QueueRow href="/review" count={reviews}>
                  {t.reviewTitle}
                </QueueRow>
              )}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function QueueRow({
  href,
  count,
  late,
  children,
}: {
  href: string;
  count?: number;
  /** A list whose every row is past its time. */
  late?: boolean;
  children: ReactNode;
}) {
  return (
    <li>
      <Link className={`line ${count === 0 ? 'is-none' : late && count ? 'is-late' : ''}`} href={href}>
        <span>{children}</span>
        {count !== undefined && (
          <span className="queue-count">
            {late && count > 0 && <Icon name="alert" size={18} />}
            <Rolling value={count} />
          </span>
        )}
      </Link>
    </li>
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

const reasons: Record<Reason, keyof typeof en> = {
  person: 'whyPerson',
  claim: 'whyClaim',
  case: 'whyCase',
  new: 'whyNew',
};
/** The old one leaves before the next one comes in from where the list is. */
const moves = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.16 } },
  exit: { opacity: 0, transition: { duration: 0.12 } },
};

function NextUp({ row }: { row: InboxRow }) {
  const t = useText();
  const readOnly = useReadOnly();
  const channelName = useChannelName();
  return (
    <m.section className="next-up" data-learn="next-up" aria-label={t.nextUp} {...moves}>
      <div className="next-head">
        <h2>{t.nextUp}</h2>
        <span className="next-wait">
          <Icon name="clock" size={18} />
          <Waiting row={row} />
        </span>
      </div>
      <Person id={row.conversation} name={row.name} travels />
      <p className="said" dir="auto">
        {row.detail}
      </p>
      <p className="next-why small">
        {[channelName(row.channel), ...row.why.map((why) => t[reasons[why]])].map((words) => (
          <bdi key={words}>{words}</bdi>
        ))}
      </p>
      <Link className="button" href={conversationLink(row.conversation, 'unanswered')}>
        <Icon name="reply" size={20} />
        {readOnly ? t.openConversation : fill(t.replyTo, { name: row.name })}
      </Link>
    </m.section>
  );
}

function CaughtUp() {
  const t = useText();
  const { counts } = useWorkspace().snapshot;
  const tasks = !!counts && counts.overdue + counts.due > 0;
  return (
    <m.section className="next-up" data-learn="next-up" aria-label={t.nextUp} {...moves}>
      <span className="threadline" aria-hidden="true">
        <ThreadStroke reached={1} />
      </span>
      <p className="person">
        <strong>{t.caughtUp}</strong>
      </p>
      <p>{t.caughtUpHelp}</p>
      <Link className="button" href={tasks ? '/tasks' : '/inbox'}>
        {tasks ? t.goToTasks : t.openInbox}
      </Link>
    </m.section>
  );
}
