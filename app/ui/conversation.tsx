'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import { Composer, type Draft, useDraft } from './composer';
import Consent from './consent';
import { ContactCard } from './contact';
import { load, useRecord } from './data';
import { Deals } from './deals';
import { useQueue } from './inbox';
import { Person } from './frame';
import { useChannelName, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { Sheet, useMedia } from './sheet';
import { useReadOnly } from './support';
import { ThreadLoader } from './thread-line';

type Message = ConversationRecord['messages'][number];

export function Conversation({ id }: { id: string }) {
  const t = useText();
  const { cache } = useWorkspace();
  const queue = useQueue();
  const { value, error, retry } = useRecord<ConversationRecord>(`/api/conversations/${id}`);
  const name = value?.contact.name ?? (cache.get(`name:${id}`) as string | undefined);
  const back = queue === 'all' ? '/inbox' : `/inbox?queue=${queue}`;

  useEffect(() => {
    if (name) document.title = `${name} · ${t.brand}`;
  }, [name, t.brand]);

  if (value && error !== 'missing') return <OpenConversation key={id} record={value} back={back} />;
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

function OpenConversation({ record, back }: { record: ConversationRecord; back: string }) {
  const t = useText();
  const channelName = useChannelName();
  const { conversation, contact } = record;
  const readOnly = useReadOnly();
  const wide = useMedia('(min-width: 1100px)');
  const draft = useDraft(conversation.id, record.messages.at(-1)?.id ?? '');
  const context = (close?: () => void) => <Context record={record} draft={draft} onUsed={close} />;
  return (
    <div className="conversation">
      <section className="thread" aria-label={contact.name}>
        <header className="thread-head">
          <Link className="button quiet phone-only" href={back}>
            {t.back}
          </Link>
          <h2>
            <Person id={conversation.id} name={contact.name} travels />
          </h2>
          <span className="channel muted small">{channelName(conversation.channel)}</span>
          {!wide && <Sheet label={t.customerAndOffers}>{(close) => context(close)}</Sheet>}
        </header>
        <Timeline record={record} />
        {!readOnly && <Composer record={record} draft={draft} />}
      </section>
      {wide && (
        <aside className="context" aria-label={t.customerAndOffers}>
          {context()}
        </aside>
      )}
    </div>
  );
}

function Timeline({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active, cache, run } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { id } = record.conversation;
  const [older, setOlder] = useState<Message[]>([]);
  const [earlier, setEarlier] = useState(record.earlier);
  const [loading, setLoading] = useState(false);
  const pane = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const known = useRef(new Set(record.messages.map((message) => message.id)));
  const [page, setPage] = useState(record.messages);
  const place = `scroll:thread:${id}`;

  // The newest page slides forward as messages arrive. What slides out stays on screen.
  if (page !== record.messages) {
    const fresh = new Set(record.messages.map((message) => message.id));
    setPage(record.messages);
    setOlder([...older, ...page.filter((message) => !fresh.has(message.id))]);
  }
  const messages = [...older, ...record.messages];
  const last = messages.at(-1)?.id;

  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    const kept = cache.get(place) as number | undefined;
    element.scrollTop = kept ?? element.scrollHeight;
    atEnd.current = kept === undefined;
  }, [cache, place]);
  useLayoutEffect(() => {
    const element = pane.current;
    if (element && atEnd.current) element.scrollTop = element.scrollHeight;
  }, [last]);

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
          <button
            className="quiet"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              void run(async () => {
                const found = await load<ConversationRecord>(
                  `/api/conversations/${id}?before=${messages[0].id}`,
                  active.id,
                );
                const element = pane.current;
                const height = element?.scrollHeight ?? 0;
                for (const message of found.messages) known.current.add(message.id);
                setOlder((shown) => [...found.messages, ...shown]);
                setEarlier(found.earlier);
                requestAnimationFrame(() => {
                  if (element) element.scrollTop += element.scrollHeight - height;
                });
              }).finally(() => setLoading(false));
            }}
          >
            {t.earlier}
          </button>
        </li>
      )}
      {messages.map((message) => {
        const arrived = !known.current.has(message.id);
        return (
          <m.li
            key={message.id}
            className={`message ${message.direction}`}
            initial={arrived ? { opacity: 0, y: message.direction === 'incoming' ? 16 : 72 } : false}
            animate={{ opacity: 1, y: 0 }}
            onAnimationComplete={() => known.current.add(message.id)}
          >
            {message.direction === 'note' && <strong className="meta">{t.note}</strong>}
            <p dir="auto">{message.text}</p>
            <span className="meta">
              <time dateTime={message.created_at}>{date(message.created_at)}</time>
              {message.direction === 'outgoing' &&
                record.conversation.channel === 'Demo inbox' &&
                ` · ${t.sentDemo}`}
            </span>
          </m.li>
        );
      })}
    </ol>
  );
}

function Context({
  record,
  draft,
  onUsed,
}: {
  record: ConversationRecord;
  draft: Draft;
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
      <ContactCard contact={record.contact} />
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
          <Assignment record={record} />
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

function Assignment({ record: { conversation } }: { record: ConversationRecord }) {
  const t = useText();
  const { snapshot, busy, submit, write } = useWorkspace();
  const { staff, teams } = snapshot;
  if (staff.length < 2) return null;
  return (
    <form
      className="stack"
      key={`${conversation.assignee}:${conversation.team_id}`}
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'assign',
            conversation: conversation.id,
            member: fields.get('member'),
            team: teams.length ? fields.get('team') || null : undefined,
          }),
        )
      }
    >
      <h3>{t.assignment}</h3>
      <label>
        {t.assignee}
        <select name="member" defaultValue={conversation.assignee ?? ''}>
          {staff
            .filter(({ role }) => role !== 'finance')
            .map((person) => (
              <option key={person.user_id} value={person.user_id}>
                {person.name}
              </option>
            ))}
        </select>
      </label>
      {teams.length > 0 && (
        <label>
          {t.assignedTeam}
          <select name="team" defaultValue={conversation.team_id ?? ''}>
            <option value="">{t.noTeam}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button className="quiet" disabled={busy}>
        {t.assign}
      </button>
    </form>
  );
}
