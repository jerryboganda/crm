'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import { LinkedAccounts } from './accounts';
import { Composer, type Draft, useDraft } from './composer';
import Consent from './consent';
import { ContactCard } from './contact';
import { load, useRecord } from './data';
import { Deals } from './deals';
import { HowTheyFoundUs } from './heard';
import { useQueue } from './inbox';
import { Person } from './frame';
import { LeadPriority } from './lead';
import { type Message, MessageContent } from './message';
import { HandOver, Handler } from './ownership';
import { CloseConversation, ClosedNote, Planned } from './planned';
import { useChannelName, usePreferences, useText } from './preferences';
import { AlsoHere, usePresence, useWriting } from './presence';
import { useSeen } from './seen';
import { useWorkspace } from './session';
import { Sheet, useMedia } from './sheet';
import { useReadOnly } from './support';
import { ThreadLoader } from './thread-line';
import { TimeLeft } from './time-left';

export function Conversation({ id }: { id: string }) {
  const t = useText();
  const { cache } = useWorkspace();
  const queue = useQueue();
  const { value, began, error, retry } = useRecord<ConversationRecord>(`/api/conversations/${id}`, id);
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
            <p>{error === 'missing' ? t.recordMissing : t.recordError}</p>
            {error === 'missing' ? (
              <p className="muted">{t.recordMissingHelp}</p>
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
  const people = usePresence(conversation.id, useWriting(draft.text) && !draft.note, readOnly);
  useReadNotices(conversation.id);
  const context = (close?: () => void) => (
    <>
      {!wide && !readOnly && <CloseConversation record={record} />}
      <Context record={record} draft={draft} back={back} onUsed={close} />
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
          <div className="thread-facts">
            <span className="muted small">{channelName(conversation.channel)}</span>
            {conversation.live && <TimeLeft until={conversation.window_until} />}
            <Handler record={record} silent={readOnly} />
            <AlsoHere people={people} />
            {wide && !readOnly && <CloseConversation record={record} />}
          </div>
          {!wide && <Sheet label={t.customerAndOffers}>{(close) => context(close)}</Sheet>}
        </header>
        <Timeline record={record} />
        <ClosedNote record={record} />
        {!readOnly && <Composer record={record} draft={draft} people={people} />}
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
  }, [waiting, conversation, post, refresh]);
}

function Timeline({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active, cache, run } = useWorkspace();
  const { id } = record.conversation;
  const [older, setOlder] = useState<Message[]>([]);
  const [earlier, setEarlier] = useState(record.earlier);
  const [loading, setLoading] = useState(false);
  const pane = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const known = useRef(new Set(record.messages.map((message) => message.id)));
  const [page, setPage] = useState(record.messages);
  const place = `scroll:thread:${id}`;
  const wanted = useSearchParams().get('message');
  const sought = useRef<string>(undefined);

  // The newest page slides forward as messages arrive. What slides out stays on screen.
  if (page !== record.messages) {
    const fresh = new Set(record.messages.map((message) => message.id));
    // More can come at once than one page holds. The messages in between then load like any earlier ones.
    const joins = !record.earlier || page.some((message) => fresh.has(message.id));
    setPage(record.messages);
    setOlder(joins ? [...older, ...page].filter((message) => !fresh.has(message.id)) : []);
    if (!joins) setEarlier(true);
  }
  const messages = [...older, ...record.messages];

  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    const kept = cache.get(place) as number | undefined;
    element.scrollTop = kept ?? element.scrollHeight;
    atEnd.current = kept === undefined;
  }, [cache, place]);
  /** Whoever was at the end stays there when a message is added or grows, or when the thread gets less room. */
  const stay = () => {
    const element = pane.current;
    if (element && atEnd.current) element.scrollTop = element.scrollHeight;
  };
  useLayoutEffect(stay);
  useEffect(() => {
    const room = new ResizeObserver(stay);
    room.observe(pane.current!);
    return () => room.disconnect();
  }, []);

  async function showEarlier() {
    setLoading(true);
    const shown = await run(async () => {
      const found = await load<ConversationRecord>(
        `/api/conversations/${id}?before=${messages[0].id}`,
        active.id,
      );
      const element = pane.current;
      const height = element?.scrollHeight ?? 0;
      for (const message of found.messages) known.current.add(message.id);
      setOlder((held) => [...found.messages, ...held]);
      setEarlier(found.earlier);
      requestAnimationFrame(() => {
        if (element) element.scrollTop += element.scrollHeight - height;
      });
    });
    setLoading(false);
    return shown;
  }
  useEffect(() => {
    const element = pane.current;
    if (!element || !wanted || sought.current === wanted || loading) return;
    const target = [...element.children].find((row) => (row as HTMLElement).dataset.message === wanted);
    if (!target && earlier)
      return void showEarlier().then((shown) => {
        // A failed load says so on screen. Trying again here would never end.
        if (!shown) sought.current = wanted;
      });
    sought.current = wanted;
    if (!target) return;
    atEnd.current = false;
    // One frame later, so the place kept after loading older messages is already restored.
    requestAnimationFrame(() => {
      const row = target.getBoundingClientRect();
      const view = element.getBoundingClientRect();
      element.scrollTop += row.top - view.top - Math.max(0, (view.height - row.height) / 2);
    });
  });

  return (
    <ol
      className="timeline"
      aria-label={t.timeline}
      tabIndex={0}
      ref={pane}
      onScroll={({ currentTarget: element }) => {
        atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
        if (atEnd.current) cache.delete(place);
        else cache.set(place, element.scrollTop);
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
          <m.li
            key={message.id}
            data-message={message.id}
            className={`message ${message.direction} ${message.id === wanted ? 'is-sought' : ''}`}
            initial={arrived ? { opacity: 0, y: message.direction === 'incoming' ? 16 : 72 } : false}
            animate={{ opacity: 1, y: 0 }}
            onAnimationComplete={() => known.current.add(message.id)}
          >
            <MessageContent message={message} record={record} />
          </m.li>
        );
      })}
    </ol>
  );
}

function Context({
  record,
  draft,
  back,
  onUsed,
}: {
  record: ConversationRecord;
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
      <Deals
        record={record}
        focus={deal}
        onUse={(offer, link) => {
          draft.useOffer(offer, link);
          onUsed?.();
        }}
      />
      <LeadPriority record={record} />
      <Planned record={record} />
      <ContactCard contact={record.contact} />
      {record.site && <LinkedAccounts contact={record.contact} accounts={record.accounts} />}
      <HowTheyFoundUs heard={record.heard} conversation={record.conversation.id} />
      {others.length > 0 && (
        <section>
          <h3>{t.otherConversations}</h3>
          <ul className="lines">
            {others.map((row) => (
              <li key={row.id}>
                <Link className="line" href={`/inbox/${row.id}`}>
                  <span>
                    <strong>{channelName(row.channel)}</strong>
                    <span className="muted small" dir="auto">
                      {' '}
                      {row.preview}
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
      {!readOnly && (
        <>
          <HandOver record={record} back={back} />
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
