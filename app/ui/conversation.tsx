'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import { AgentState, AgentPart, HandedOver } from './agent-chat';
import { AgentNotes } from './agent-notes';
import { LinkedAccounts } from './accounts';
import { Composer, type Draft, useDraft } from './composer';
import Consent from './consent';
import { ContactCard, CustomerTime } from './contact';
import { Cases } from './cases';
import { load, usePlace, useRecord } from './data';
import { Deals } from './deals';
import { HowTheyFoundUs } from './heard';
import { useQueue } from './inbox';
import { Person } from './frame';
import { ContactLabels } from './labels';
import { LeadPriority } from './lead';
import { type Message, MessageContent } from './message';
import { TimeWithEach } from './handling';
import { HandOver, Handler, TakeChat } from './ownership';
import { CloseConversation, ClosedNote, Planned } from './planned';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { AlsoHere, usePresence, useWriting } from './presence';
import { SamePerson } from './same-person';
import { useSeen } from './seen';
import { useWorkspace } from './session';
import { Sheet, useMedia } from './sheet';
import { openKinds } from './stages';
import { useReadOnly } from './support';
import { Summary } from './summary';
import { OtherTasks, TaskForm } from './tasks';
import { EventLine } from './thread-event';
import { ThreadLoader } from './thread-line';
import { ReplyDue, TimeLeft } from './time-left';

export function Conversation({ id }: { id: string }) {
  const t = useText();
  const { cache } = useWorkspace();
  const queue = useQueue();
  const { value, began, error, owner, retry } = useRecord<ConversationRecord>(`/api/conversations/${id}`, id);
  const name = value?.contact.name ?? (cache.get(`name:${id}`) as string | undefined);
  const back = queue === 'all' ? '/inbox' : `/inbox?queue=${queue}`;

  useEffect(() => {
    if (name) document.title = `${name} · ${t.brand}`;
  }, [name, t.brand]);

  if (value && error !== 'missing')
    return <OpenConversation key={id} record={value} began={began} back={back} />;
  return (
    <section className="thread">
      <header className="thread-head">
        <Link className="button quiet phone-only" href={back}>
          {t.back}
        </Link>
        {name && error !== 'missing' && (
          <h2>
            <Person id={id} name={name} travels />
          </h2>
        )}
      </header>
      <div className="timeline">
        {error ? (
          <div role="alert" className="stack tight">
            <p>
              {error !== 'missing'
                ? t.recordError
                : owner
                  ? fill(t.alreadyTaken, { name: owner })
                  : t.recordMissing}
            </p>
            {error === 'missing' ? (
              <p className="muted">{owner ? t.takenHelp : t.recordMissingHelp}</p>
            ) : (
              <button className="quiet" onClick={retry}>
                {t.retry}
              </button>
            )}
          </div>
        ) : (
          <ThreadLoader label={t.loading} />
        )}
      </div>
    </section>
  );
}

function OpenConversation({
  record,
  began,
  back,
}: {
  record: ConversationRecord;
  began?: number;
  back: string;
}) {
  const t = useText();
  const channelName = useChannelName();
  const { conversation, contact } = record;
  const place = useRef<HTMLDivElement>(null);
  const heard = record.messages.filter(({ direction }) => direction === 'incoming');
  useSeen(place, { path: conversation.id, began, ids: heard.map(({ id }) => id) });
  const readOnly = useReadOnly();
  const wide = useMedia('(min-width: 1100px)');
  const draft = useDraft(conversation.id, record.latest ?? '', record.messages);
  const present = usePresence(conversation.id, useWriting(draft.text) && !draft.note, readOnly);
  useReadNotices(conversation.id);
  const open = record.opportunities.filter(({ stage }) => openKinds.includes(stage));
  // With several deals nobody but the person knows which one is meant, so the follow-up is about the chat.
  const onlyDeal = open.length === 1 ? open[0] : undefined;
  const context = (close?: () => void) => (
    <>
      {!wide && !readOnly && <CloseConversation record={record} />}
      <Context record={record} began={began} draft={draft} back={back} onUsed={close} />
    </>
  );
  return (
    <div className="conversation" ref={place}>
      <section className="thread" aria-label={contact.name}>
        <header className="thread-head">
          <Link className="button back phone-only" href={back} aria-label={t.back} title={t.back} />
          <h2>
            <Person id={conversation.id} name={contact.name} travels />
          </h2>
          {!wide && (
            <Link className="line-link small" href={`/customers/${contact.id}`}>
              {t.viewProfile}
            </Link>
          )}
          <div className="thread-facts">
            <span className="muted small">
              {channelName(conversation.channel)}
              {conversation.surface && ` · ${t.kindInstagram}`}
              {conversation.account && conversation.account !== conversation.channel && (
                <>
                  {' · '}
                  <bdi>{conversation.account}</bdi>
                </>
              )}
            </span>
            {conversation.live && <TimeLeft until={conversation.window_until} />}
            {record.waiting && <ReplyDue {...record.waiting} />}
            <CustomerTime zone={contact.time_zone} />
            <Handler record={record} />
            <AgentState agent={record.agent} />
            <AlsoHere {...present} />
          </div>
          <div className="thread-acts">
            {!readOnly && <TakeChat record={record} />}
            <Sheet label={t.summary} fresh>
              {() => <Summary record={record} />}
            </Sheet>
            {!readOnly && (
              <Sheet label={t.followUp} fresh>
                {(close) => (
                  <TaskForm
                    about={onlyDeal ? { opportunity: onlyDeal.id } : { conversation: conversation.id }}
                    helpers={record.helpers}
                    note={t.followupNote}
                    onAdded={close}
                  />
                )}
              </Sheet>
            )}
            {wide ? (
              !readOnly && <CloseConversation record={record} />
            ) : (
              <Sheet label={t.customerAndOffers}>{(close) => context(close)}</Sheet>
            )}
          </div>
          {conversation.subject && (
            <p className="thread-subject">
              <span className="sr-only">{t.mailSubject}: </span>
              <bdi>{conversation.subject}</bdi>
            </p>
          )}
        </header>
        <Timeline record={record} />
        <ClosedNote record={record} />
        <HandedOver record={record} />
        {!readOnly && <Composer record={record} draft={draft} present={present} back={back} />}
      </section>
      {wide && (
        <aside className="context" aria-label={t.customerAndOffers}>
          {context()}
        </aside>
      )}
    </div>
  );
}

/** Opening the chat is reading what was said about it. */
function useReadNotices(conversation: string) {
  const { snapshot, post, refresh } = useWorkspace();
  const waiting = snapshot.notices.some((notice) => notice.conversation === conversation);
  useEffect(() => {
    if (!waiting) return;
    void post('/api/workspace', { action: 'read-notices', conversation })
      .then(() => refresh())
      .catch(() => {});
    // Each load brings the notices anew, so one that came while the chat was open, or whose reading got lost, counts too.
  }, [waiting, conversation, post, refresh, snapshot.notices]);
}

/** A message, and how far its top stands from the top of the pane. Without a distance it goes to the middle. */
type Place = { message: string; offset?: number };

function Timeline({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active, run } = useWorkspace();
  const { id } = record.conversation;
  const [older, setOlder] = useState<Message[]>([]);
  const [earlier, setEarlier] = useState(record.earlier);
  const [loading, setLoading] = useState(false);
  const pane = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  const known = useRef(new Set(record.messages.map((message) => message.id)));
  const [page, setPage] = useState(record.messages);
  const [restarts, setRestarts] = useState(0);
  const place = usePlace<Place>(`thread:${id}`);
  // Where to go as soon as that message is loaded. Until then nothing on screen counts as a reading place.
  const goal = useRef<Place>(null);
  const fetching = useRef(false);
  const params = useSearchParams();
  const asked = params.get('message');
  const [marked, setMarked] = useState(asked);
  if (asked && asked !== marked) setMarked(asked);

  if (page !== record.messages) {
    const fresh = new Set(record.messages.map((message) => message.id));
    // More can come at once than one page holds. The messages in between then load like any earlier ones.
    const joins = !record.earlier || page.some((message) => fresh.has(message.id));
    setPage(record.messages);
    // The newest page slides forward as messages arrive. What slides out stays on screen.
    setOlder(joins ? [...older, ...page].filter((message) => !fresh.has(message.id)) : []);
    if (!joins) {
      setEarlier(true);
      setRestarts(restarts + 1);
    }
  }
  const messages = [...older, ...record.messages];
  const oldest = useRef<string>(undefined);

  const isAtEnd = (element: HTMLElement) =>
    element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  const note = (element: HTMLElement) => {
    atEnd.current = isAtEnd(element);
    lastTop.current = element.scrollTop;
  };
  const rows = () => [...pane.current!.querySelectorAll<HTMLElement>('[data-message]')];
  function here(): Place | null {
    const { top } = pane.current!.getBoundingClientRect();
    const row = rows().find((element) => element.getBoundingClientRect().bottom > top);
    return row ? { message: row.dataset.message!, offset: row.getBoundingClientRect().top - top } : null;
  }

  useLayoutEffect(() => {
    goal.current = place.read();
  }, [place, restarts]);
  useLayoutEffect(() => {
    if (asked) goal.current = { message: asked };
  }, [asked]);
  useLayoutEffect(() => {
    oldest.current = messages[0]?.id;
    const target = goal.current && rows().find((row) => row.dataset.message === goal.current!.message);
    if (!target) return;
    const element = pane.current!;
    const row = target.getBoundingClientRect();
    const view = element.getBoundingClientRect();
    element.scrollTop +=
      row.top - view.top - (goal.current!.offset ?? Math.max(0, (view.height - row.height) / 2));
    goal.current = null;
    note(element);
  });
  /** Whoever was at the end stays there when a message is added or grows, or when the thread gets less room. */
  const stay = () => {
    const element = pane.current;
    if (!element || !atEnd.current) return;
    // A render can come between a scroll and its event. Whoever has moved up by then is reading there.
    if (element.scrollTop < lastTop.current && !isAtEnd(element)) return;
    element.scrollTop = element.scrollHeight;
    note(element);
  };
  useLayoutEffect(stay);
  useEffect(() => {
    const room = new ResizeObserver(stay);
    room.observe(pane.current!);
    return () => room.disconnect();
  }, []);
  useEffect(() => {
    if (!asked) return;
    // The address lets go of the message once it is on its way, so a reload keeps the place read since.
    const rest = new URLSearchParams(params);
    rest.delete('message');
    window.history.replaceState(null, '', `${window.location.pathname}${rest.size ? `?${rest}` : ''}`);
  }, [asked, params]);

  async function showEarlier() {
    fetching.current = true;
    setLoading(true);
    const before = messages[0].id;
    const shown = await run(async () => {
      const found = await load<ConversationRecord>(`/api/conversations/${id}?before=${before}`, active.id);
      if (!pane.current || oldest.current !== before) return;
      for (const message of found.messages) known.current.add(message.id);
      goal.current ??= here();
      setOlder((held) => [...found.messages, ...held]);
      setEarlier(found.earlier);
    });
    fetching.current = false;
    setLoading(false);
    return shown;
  }
  useEffect(() => {
    if (!goal.current || fetching.current) return;
    if (earlier)
      return void showEarlier().then((shown) => {
        // A failed load says so on screen. Trying again here would never end.
        if (!shown) goal.current = null;
      });
    // The message is gone, and its thread opens on the newest one like any other.
    goal.current = null;
    place.keep(null);
  });

  return (
    <ol
      className="timeline"
      aria-label={t.timeline}
      tabIndex={0}
      ref={pane}
      onScroll={({ currentTarget: element }) => {
        if (goal.current) return;
        note(element);
        place.keep(atEnd.current ? null : here());
      }}
    >
      {earlier && (
        <li className="earlier">
          <button className="quiet" disabled={loading} onClick={() => void showEarlier()}>
            {t.earlier}
          </button>
        </li>
      )}
      {messages.map((message) => {
        const arrived = !known.current.has(message.id);
        return (
          <Fragment key={message.id}>
            {message.events.map((event) => (
              <EventLine event={event} key={event.id} />
            ))}
            <m.li
              data-message={message.id}
              className={`message ${message.direction} ${message.id === marked ? 'is-sought' : ''}`}
              initial={arrived ? { opacity: 0, y: message.direction === 'incoming' ? 16 : 72 } : false}
              animate={{ opacity: 1, y: 0 }}
              onAnimationComplete={() => known.current.add(message.id)}
            >
              <MessageContent message={message} record={record} />
            </m.li>
          </Fragment>
        );
      })}
      {record.events.map((event) => (
        <EventLine event={event} key={event.id} />
      ))}
    </ol>
  );
}

function Context({
  record,
  began,
  draft,
  back,
  onUsed,
}: {
  record: ConversationRecord;
  began?: number;
  draft: Draft;
  back: string;
  onUsed?: () => void;
}) {
  const t = useText();
  const channelName = useChannelName();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const readOnly = useReadOnly();
  const deal = useSearchParams().get('deal');
  const others = record.contact.conversations.filter(({ id }) => id !== record.conversation.id);
  return (
    <div className="context">
      <ContactLabels contact={record.contact} began={began} />
      <Deals
        record={record}
        focus={deal}
        onUse={(offer, link) => {
          draft.useOffer(offer, link);
          onUsed?.();
        }}
      />
      <OtherTasks
        tasks={record.tasks}
        about={{ conversation: record.conversation.id }}
        helpers={record.helpers}
      />
      <Cases
        cases={record.cases}
        held={record.inCase}
        about={{ conversation: record.conversation.id }}
        orders={record.orders}
      />
      <AgentPart record={record} readOnly={readOnly} />
      <AgentNotes record={record} readOnly={readOnly} onShow={onUsed} />
      <LeadPriority record={record} />
      <Planned record={record} onNoted={draft.passNote} />
      <ContactCard contact={record.contact} />
      <SamePerson contact={record.contact} />
      {record.site && (
        <LinkedAccounts contact={record.contact} accounts={record.accounts} deals={record.opportunities} />
      )}
      <HowTheyFoundUs heard={record.heard} conversation={record.conversation.id} />
      {others.length > 0 && (
        <section>
          <h3>{t.otherConversations}</h3>
          <ul className="lines">
            {others.map((row) => (
              <li key={row.id}>
                <Link className="line" href={`/inbox/${row.id}`}>
                  <span className="stack tight">
                    <strong>{channelName(row.channel)}</strong>
                    <span className="muted small">
                      <bdi>{row.subject ?? row.preview}</bdi>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p>
        <Link href={`/customers/${record.contact.id}`}>{t.openCustomer}</Link>
      </p>
      <TimeWithEach handling={record.handling} />
      {!readOnly && (
        <>
          <HandOver record={record} back={back} onNoted={draft.passNote} />
          <Consent
            workspace={active.id}
            conversation={record.conversation.id}
            locale={locale}
            timeZone={active.time_zone}
          />
        </>
      )}
    </div>
  );
}
