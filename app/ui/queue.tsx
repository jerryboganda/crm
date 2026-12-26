'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { InboxRow, Queue as QueueName, ViewFilters } from '../../src/inbox';
import type { SavedView } from '../../src/saved-views';
import type { Reason } from '../../src/urgency';
import type { en } from '../language';
import { type ListPlace, useList, usePlace, useScrollMemory } from './data';
import { Person } from './frame';
import { LabelFilter } from './labels';
import { priorityLabels, useLeadReasons } from './lead';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { useSeen } from './seen';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { useEachMinute } from './time-left';
import { useStages } from './use-stages';

type Filters = Omit<ViewFilters, 'queue' | 'q'>;

export const queueLabels: Record<QueueName, keyof typeof en> = {
  all: 'all',
  mine: 'viewMine',
  unassigned: 'viewUnassigned',
  unanswered: 'unread',
  late: 'viewLate',
  due: 'dueToday',
  overdue: 'followups',
  scheduled: 'due',
  new: 'newEnquiries',
  leads: 'likelyBuyers',
  awaiting: 'awaiting',
};
const reasonLabels: Record<Reason, keyof typeof en> = {
  person: 'whyPerson',
  claim: 'whyClaim',
  case: 'whyCase',
  new: 'whyNew',
};
/** These list tasks and offers, which have a date of their own. */
const dated: QueueName[] = ['due', 'overdue', 'scheduled', 'awaiting'];
export const isQueue = (value: string | null): value is QueueName => !!value && value in queueLabels;

export function conversationLink(conversation: string, queue: QueueName = 'all', deal?: string | null) {
  const query = new URLSearchParams();
  if (queue !== 'all') query.set('queue', queue);
  if (deal) query.set('deal', deal);
  return `/inbox/${conversation}${query.size ? `?${query}` : ''}`;
}

/** Remembers names so a conversation can open with its heading already in place. */
export function useInboxRows(queue: QueueName, filters: Filters & { q?: string } = {}, held?: number) {
  const { cache } = useWorkspace();
  const params = new URLSearchParams({ queue, ...filters });
  const path = `/api/inbox?${params}`;
  const list = useList<InboxRow>(path, { held, live: true });
  for (const row of list.rows ?? []) cache.set(`name:${row.conversation}`, row.name);
  return { ...list, path };
}

export function InboxQueue({
  queue,
  open,
  deal,
  onQueue,
}: {
  queue: QueueName;
  open?: string;
  deal?: string | null;
  onQueue: (queue: QueueName) => void;
}) {
  const t = useText();
  const { active, cache } = useWorkspace();
  const { date, since } = useFormats(active.time_zone);
  const channelName = useChannelName();
  useEachMinute();
  const saved = cache.get('inbox:search') as { typed: string; filters: Filters } | undefined;
  const [typed, setTyped] = useState(saved?.typed ?? '');
  const [q, setQ] = useState(saved?.typed.trim() ?? '');
  const [filters, setFilters] = useState<Filters>(saved?.filters ?? {});
  const wanted = { ...(q && { q }), ...filters };
  const narrowed = Object.keys(wanted).length > 0;
  const place = usePlace<ListPlace>(`inbox:${new URLSearchParams({ queue, ...wanted })}`);
  const list = useInboxRows(queue, wanted, place.read()?.rows);
  const { rows, more, busy, failed, retry, showMore } = list;
  const shown = useRef<HTMLUListElement>(null);
  useSeen(shown, { path: list.path, began: list.began, ids: rows?.map(({ message }) => message) ?? [] });
  const reasons = useLeadReasons();
  const pane = useScrollMemory(place, rows?.length, open);

  useEffect(() => {
    cache.set('inbox:search', { typed, filters });
    const timer = window.setTimeout(() => setQ(typed.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [typed, filters, cache]);

  return (
    <div className="inbox-scroll stack" ref={pane}>
      <label>
        {t.search}
        <input
          type="search"
          maxLength={140}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <Narrow filters={filters} onChange={setFilters} queue={queue} onQueue={onQueue} />
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.queueError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!rows && !failed && (
        <p className="muted" role="status">
          {t.queueLoading}
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="rows" aria-label={t[queueLabels[queue]]} ref={shown}>
          {rows.map((row) => {
            const here = row.conversation === open && (!row.opportunity || !deal || row.opportunity === deal);
            return (
              <m.li layout="position" key={row.key}>
                <Link
                  className="thread-row"
                  href={conversationLink(row.conversation, queue, row.opportunity)}
                  prefetch={false}
                  aria-current={here ? 'true' : undefined}
                >
                  <Person
                    id={row.conversation}
                    name={row.name}
                    travels={row.conversation !== open && !row.opportunity}
                  />
                  <span className="detail">
                    {row.subject && (
                      <span className="row-subject" dir="auto">
                        {row.subject}
                      </span>
                    )}
                    <span dir="auto">{row.detail}</span>
                  </span>
                  {row.lead && (
                    <span className="why">
                      <strong className={row.lead.priority === 'high' ? 'unowned' : undefined}>
                        {t[priorityLabels[row.lead.priority]]}
                      </strong>
                      {': '}
                      <bdi>{reasons(row.lead)}</bdi>
                    </span>
                  )}
                  {row.why.length > 0 && (
                    <span className="row-reasons">
                      <span className="sr-only">{t.whyHere}: </span>
                      {row.why.map((reason) => (
                        <span className="reason" key={reason}>
                          {t[reasonLabels[reason]]}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="when">
                    <span>
                      <bdi>{channelName(row.channel)}</bdi>
                      {row.agent && !row.closed && (
                        <>
                          {' · '}
                          {row.agent === 'answers' ? t.agentAnswers : t.agentPaused}
                        </>
                      )}
                      {' · '}
                      {row.waitingSince && !dated.includes(queue) ? (
                        <time dateTime={row.waitingSince} title={date(row.waitingSince)}>
                          {fill(t.waitingFor, { time: since(row.waitingSince) })}
                        </time>
                      ) : (
                        <time dateTime={row.at}>{date(row.at)}</time>
                      )}
                    </span>
                    {row.closed ? (
                      <strong>{t.closedMark}</strong>
                    ) : (
                      !row.assignee && <strong className="unowned">{t.sharedQueue}</strong>
                    )}
                  </span>
                </Link>
              </m.li>
            );
          })}
        </ul>
      )}
      {rows?.length === 0 &&
        (narrowed ? (
          <div className="stack tight">
            <p className="muted">{t.noMatches}</p>
            <button
              className="quiet"
              onClick={() => {
                setTyped('');
                setQ('');
                setFilters({});
              }}
            >
              {t.clearFilters}
            </button>
          </div>
        ) : (
          <p className="muted">{queue === 'all' ? t.empty : t.noItems}</p>
        ))}
      {more && (
        <button className="quiet" disabled={busy} onClick={() => void showMore()}>
          {t.showMore}
        </button>
      )}
    </div>
  );
}

function Narrow({
  filters,
  onChange,
  queue,
  onQueue,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  queue: QueueName;
  onQueue: (queue: QueueName) => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const [opened, setOpened] = useState(false);
  const [views, setViews] = useState<SavedView[]>();
  const [chosen, setChosen] = useState('');
  const [notice, setNotice] = useState<'viewError' | 'viewLimit' | 'viewSaved' | 'viewRemoved'>();
  const [busy, setBusy] = useState(false);
  const channelName = useChannelName();
  const readOnly = useReadOnly();
  const { colleagues: people, viewer, products, channels } = snapshot;
  const stages = useStages();
  const count = Object.keys(filters).length;
  const view = views?.find(({ id, filters: kept }) => id === chosen && (!kept.queue || kept.queue === queue));

  async function send(action?: object) {
    setBusy(true);
    setNotice(undefined);
    try {
      const response = await fetch('/api/saved-views', {
        method: action ? 'POST' : 'GET',
        headers: { 'x-workspace': active.id, 'content-type': 'application/json' },
        cache: 'no-store',
        body: action && JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error === 'viewLimit' ? 'viewLimit' : 'viewError');
        return false;
      }
      setViews(result);
      return true;
    } catch {
      setNotice('viewError');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const pick = (key: keyof Filters, value: string) => {
    const { [key]: removed, ...rest } = filters;
    setChosen('');
    onChange(value ? { ...rest, [key]: value } : rest);
  };

  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        setOpened(true);
        if (!views && !readOnly) void send();
      }}
    >
      <summary>
        {t.filters}
        {count > 0 && ` (${new Intl.NumberFormat(locale).format(count)})`}
      </summary>
      <div className="stack">
        {views && views.length > 0 && (
          <label>
            {t.savedView}
            <select
              value={view?.id ?? ''}
              onChange={(event) => {
                const next = views.find(({ id }) => id === event.target.value);
                setChosen(event.target.value);
                if (next) {
                  const { queue: kept, q, ...rest } = next.filters;
                  onChange(rest);
                  // A view from before lists were part of it stays on the list that is open.
                  if (kept && kept !== queue) onQueue(kept);
                } else onChange({});
              }}
            >
              <option value="">{t.noView}</option>
              {views.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {people.length > 1 && (
          <label>
            {t.handledBy}
            <select value={filters.owner ?? ''} onChange={(event) => pick('owner', event.target.value)}>
              <option value="">{t.anyone}</option>
              <option value="none">{t.sharedQueue}</option>
              {(active.role === 'agent' ? people.filter(({ user_id }) => user_id === viewer) : people).map(
                (person) => (
                  <option key={person.user_id} value={person.user_id}>
                    {person.name}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        {channels.length > 1 && (
          <label>
            {t.channel}
            <select value={filters.channel ?? ''} onChange={(event) => pick('channel', event.target.value)}>
              <option value="">{t.anyChannel}</option>
              {channels.map((name) => (
                <option key={name} value={name}>
                  {channelName(name)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t.stage}
          <select value={filters.stage ?? ''} onChange={(event) => pick('stage', event.target.value)}>
            <option value="">{t.anyStage}</option>
            {stages.options(filters.stage).map(({ value, name }) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {products.length > 0 && (
          <label>
            {t.offeredItem}
            <select value={filters.product ?? ''} onChange={(event) => pick('product', event.target.value)}>
              <option value="">{t.anyItem}</option>
              {products.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {opened && <LabelFilter chosen={filters.label} onChange={(label) => pick('label', label)} />}
        <label>
          {t.replyStatus}
          <select
            value={filters.pending ? 'pending' : filters.replied ? 'replied' : ''}
            onChange={(event) => {
              const { pending, replied, ...rest } = filters;
              setChosen('');
              onChange(event.target.value ? { ...rest, [event.target.value]: '1' } : rest);
            }}
          >
            <option value="">{t.anyReply}</option>
            <option value="pending">{t.pendingOnly}</option>
            <option value="replied">{t.answeredOnly}</option>
          </select>
        </label>
        {(count > 0 || queue !== 'all') && !view && !readOnly && (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const fields = new FormData(form);
              void send({
                action: 'save',
                name: fields.get('viewName'),
                shared: fields.has('viewShared'),
                filters: { ...filters, queue },
              }).then((saved) => {
                if (!saved) return;
                form.reset();
                setNotice('viewSaved');
              });
            }}
          >
            <label>
              {t.viewName}
              <input name="viewName" required maxLength={80} />
            </label>
            {['owner', 'manager'].includes(active.role) && active.scope === 'all' && (
              <label className="toggle">
                <input name="viewShared" type="checkbox" />
                {t.shareView}
              </label>
            )}
            <button className="quiet" disabled={busy}>
              {t.saveView}
            </button>
          </form>
        )}
        {view && (view.mine || active.role === 'owner') && (
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              void send({ action: 'remove', id: view.id }).then((removed) => {
                if (!removed) return;
                setChosen('');
                onChange({});
                setNotice('viewRemoved');
              })
            }
          >
            {t.removeView}
          </button>
        )}
        <p
          className={notice === 'viewError' || notice === 'viewLimit' ? 'notice warning' : 'notice'}
          role="status"
        >
          {notice && t[notice]}
        </p>
      </div>
    </details>
  );
}
