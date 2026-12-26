'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import type { InboxRow } from '../../src/inbox';
import { Page, Person } from './frame';
import { SalesOnly } from './inbox';
import { useText } from './preferences';
import { conversationLink, useInboxRows } from './queue';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { TaskDone } from './tasks';
import { ThreadLoader } from './thread-line';
import { serverNow } from './now';

type List = ReturnType<typeof useInboxRows>;

/** Every follow-up this person can work on, by when it is due. */
export function WorkList() {
  const { active } = useWorkspace();
  return active.role === 'finance' ? <SalesOnly /> : <Lists />;
}

function Lists() {
  const t = useText();
  const { active } = useWorkspace();
  const overdue = useInboxRows('overdue');
  const today = useInboxRows('due');
  const planned = useInboxRows('scheduled');
  const dayOf = (at: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: active.time_zone, dateStyle: 'short' }).format(at);
  // What is planned starts with the rest of today, which has a list of its own.
  const later = planned.rows?.filter(({ at }) => dayOf(Date.parse(at)) > dayOf(serverNow()));
  const lists = [overdue, today, planned];
  if (lists.some(({ failed, rows }) => failed && !rows))
    return (
      <Page title={t.tasks}>
        <div role="alert" className="stack tight">
          <p>{t.queueError}</p>
          <div>
            <button className="quiet" onClick={() => lists.forEach(({ retry }) => retry())}>
              {t.retry}
            </button>
          </div>
        </div>
      </Page>
    );
  if (lists.some(({ rows }) => !rows))
    return (
      <Page title={t.tasks}>
        <ThreadLoader label={t.loading} />
      </Page>
    );
  return (
    <Page title={t.tasks}>
      {!overdue.rows?.length && !planned.rows?.length && <p className="muted">{t.tasksNone}</p>}
      <Tasks name={t.tasksOverdue} list={overdue} rows={overdue.rows} late />
      <Tasks name={t.today} list={today} rows={today.rows} />
      <Tasks name={t.tasksLater} list={planned} rows={later} />
    </Page>
  );
}

function Tasks({ name, list, rows, late }: { name: string; list: List; rows?: InboxRow[]; late?: boolean }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  if (!rows?.length && !list.more) return null;
  return (
    <section className="panel stack tight" aria-label={name}>
      <h2>{name}</h2>
      <ul className="lines">
        {rows?.map((row) => (
          <m.li layout="position" key={row.key} className="stack tight">
            <Link
              className="line"
              href={conversationLink(row.conversation, 'all', row.opportunity)}
              prefetch={false}
            >
              <span className="stack tight">
                <Person id={row.conversation} name={row.name} travels={false} />
                <span className="reply-body" dir="auto">
                  {row.detail}
                </span>
                {row.worker?.id !== snapshot.viewer && (
                  <span className={`small ${row.worker ? 'muted' : 'unowned'}`}>
                    <bdi>{row.worker?.name ?? t.nobody}</bdi>
                  </span>
                )}
              </span>
              <time className={`small ${late ? 'is-late' : 'muted'}`} dateTime={row.at}>
                {date(row.at)}
              </time>
            </Link>
            {!readOnly && <TaskDone task={row.key} />}
          </m.li>
        ))}
      </ul>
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
