'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { InboxRow } from '../../src/inbox';
import { useDayName } from './day-list';
import { Empty, Skeleton } from './empty';
import { Page, Person } from './frame';
import { SalesOnly } from './inbox';
import { LoadFault } from './load-fault';
import { serverNow } from './now';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink, useInboxRows } from './queue';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { MoveTask, TaskDone } from './tasks';
import { useEachMinute } from './time-left';
import { State } from './toolbar';

type List = ReturnType<typeof useInboxRows>;

/** Every follow-up this person can work on, by when it is due. */
export function WorkList() {
  const { active } = useWorkspace();
  return active.role === 'finance' ? <SalesOnly page="tasks" /> : <Lists />;
}

function Lists() {
  const t = useText();
  const { active } = useWorkspace();
  const overdue = useInboxRows('overdue');
  const today = useInboxRows('due');
  const planned = useInboxRows('scheduled');
  const dayName = useDayName(active.time_zone);
  const dayOf = (at: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: active.time_zone, dateStyle: 'short' }).format(at);
  // What is planned starts with the rest of today, which has a list of its own.
  const later = planned.rows?.filter(({ at }) => dayOf(Date.parse(at)) > dayOf(serverNow())) ?? [];
  const lists = [overdue, today, planned];
  const loaded = lists.every(({ rows }) => rows);
  const failed = lists.some((list) => list.failed && !list.rows);
  const now = !!(overdue.rows?.length || today.rows?.length || overdue.more || today.more);
  const days = Map.groupBy(later, ({ at }) => dayName(at));
  return (
    <Page title={t.tasks} note={t.tasksNote}>
      {failed ? (
        <LoadFault label={t.queueError} onRetry={() => lists.forEach(({ retry }) => retry())} />
      ) : !loaded ? (
        <Skeleton rows={5} label={t.loading} />
      ) : !overdue.rows?.length && !planned.rows?.length ? (
        <Empty
          icon="tasks"
          title={t.tasksNoneTitle}
          text={t.tasksNone}
          action={
            <Link className="button quiet" href="/inbox">
              {t.openInbox}
            </Link>
          }
        />
      ) : (
        <div className={now && (later.length || planned.more) ? 'work-columns' : 'work-column'}>
          {now && (
            <div className="stack">
              <Tasks name={t.tasksOverdue} list={overdue} shown={overdue.rows?.length}>
                <Rows rows={overdue.rows ?? []} late />
              </Tasks>
              <Tasks name={t.today} list={today} shown={today.rows?.length}>
                <Rows rows={today.rows ?? []} />
              </Tasks>
            </div>
          )}
          <Tasks name={t.tasksLater} list={planned} shown={later.length}>
            {[...days].map(([day, rows]) => (
              <div key={day} className="task-day">
                <h3>{day}</h3>
                <Rows rows={rows} />
              </div>
            ))}
          </Tasks>
        </div>
      )}
    </Page>
  );
}

function Tasks({
  name,
  list,
  shown,
  children,
}: {
  name: string;
  list: List;
  shown?: number;
  children: ReactNode;
}) {
  const t = useText();
  if (!shown && !list.more) return null;
  return (
    <section className="panel stack tight" aria-label={name}>
      <h2>{name}</h2>
      {children}
      {list.more && (
        <div>
          <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </section>
  );
}

function Rows({ rows, late }: { rows: InboxRow[]; late?: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const { date, since } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  useEachMinute();
  // Its heading says the day already. What is late has no such heading.
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  return (
    <ul className="lines">
      <AnimatePresence initial={false}>
        {rows.map((row) => (
          <m.li
            layout="position"
            key={row.key}
            className="task-row"
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <Link
              className="line"
              href={conversationLink(row.conversation, 'all', row.opportunity)}
              prefetch={false}
            >
              <span className="stack tight">
                <Person id={row.conversation} name={row.name} travels={false} />
                <span className="reply-body">
                  <bdi>{row.detail}</bdi>
                </span>
                {row.worker?.id !== snapshot.viewer && (
                  <span className={`small ${row.worker ? 'muted' : 'unowned'}`}>
                    <bdi>{row.worker?.name ?? t.nobody}</bdi>
                  </span>
                )}
              </span>
              <time dateTime={row.at} title={date(row.at)}>
                <State tone={late ? 'bad' : 'off'} icon={late ? undefined : 'clock'}>
                  {late ? fill(t.taskLate, { time: since(row.at) }) : time.format(new Date(row.at))}
                </State>
              </time>
            </Link>
            {!readOnly && (
              <div className="actions">
                <TaskDone task={row.key} name={`task-${row.key}`} />
                <MoveTask
                  main
                  key={row.at}
                  task={{ id: row.key, due: row.at, note: row.detail ?? '' }}
                  name={`task-${row.key}`}
                />
              </div>
            )}
          </m.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
