'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InboxRow, Queue as QueueName, ViewFilters } from '../../src/inbox';
import type { SavedView } from '../../src/saved-views';
import type { Reason } from '../../src/urgency';
import type { en } from '../language';
import type { Labels } from '../../src/labels';
import { type ListPlace, useList, usePlace, useRecord, useScrollMemory } from './data';
import { Empty, Skeleton } from './empty';
import { Person } from './frame';
import { Icon } from './icons';
import { LabelFilter, labelsPath } from './labels';
import { priorityLabels, useLeadReasons } from './lead';
import { LoadFault } from './load-fault';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { useSeen } from './seen';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { useClock, useEachMinute } from './time-left';
import { FilterChips, SearchBox } from './toolbar';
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
/** These have a button of their own above the rows. Any other list is chosen among the filters. */
export const quickQueues = ['all', 'unanswered', 'mine'] as const;
const isQuick = (queue: QueueName) => quickQueues.some((name) => name === queue);
/** These list tasks and offers, which have a date of their own. */
const dated: QueueName[] = ['due', 'overdue', 'scheduled', 'awaiting'];
/** The server puts whoever waits first in these, so they fall into two parts. */
const ranked: QueueName[] = ['all', 'mine', 'unassigned'];
const longestSearch = 140;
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
  const { brief } = useClock(active.time_zone);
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

  const clear = () => {
    setTyped('');
    setQ('');
    setFilters({});
  };
  const firstWaiting = rows?.find(({ waitingSince }) => waitingSince)?.key;
  const answered = ranked.includes(queue) && rows ? rows.findIndex(({ waitingSince }) => !waitingSince) : -1;
  const parted = answered > 0 && rows!.slice(answered).every(({ waitingSince }) => !waitingSince);

  return (
    <div className="inbox-scroll stack" ref={pane}>
      <div className="inbox-tools" data-key="search">
        <SearchBox
          label={t.search}
          placeholder={t.searchShort}
          value={typed}
          onChange={(value) => setTyped(value.slice(0, longestSearch))}
        />
        <Narrow filters={filters} onChange={setFilters} queue={queue} onQueue={onQueue} />
      </div>
      <ActiveFilters
        filters={filters}
        onChange={setFilters}
        queue={queue}
        onQueue={onQueue}
        empty={rows?.length === 0}
      />
      {failed && <LoadFault label={t.queueError} onRetry={retry} />}
      {!rows && !failed && <Skeleton rows={6} label={t.queueLoading} />}
      {rows && rows.length > 0 && (
        <ul className="rows" aria-label={t[queueLabels[queue]]} ref={shown}>
          {rows.flatMap((row, at) => {
            const here = row.conversation === open && (!row.opportunity || !deal || row.opportunity === deal);
            const waits = row.waitingSince && !dated.includes(queue) ? row.waitingSince : null;
            const item = (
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
                  {waits ? (
                    <time
                      className={`row-time ${queue === 'late' || row.key === firstWaiting ? 'is-first' : ''}`}
                      dateTime={waits}
                      title={date(waits)}
                    >
                      <WaitWords time={since(waits)} />
                    </time>
                  ) : (
                    !dated.includes(queue) && (
                      <time className="row-time" dateTime={row.at} title={date(row.at)}>
                        {brief(row.at)}
                      </time>
                    )
                  )}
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
                  <span className="when">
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
                    <span>
                      <bdi>{channelName(row.channel)}</bdi>
                      {row.agent && !row.closed && (
                        <>
                          {' · '}
                          {row.agent === 'answers' ? t.agentAnswers : t.agentPaused}
                        </>
                      )}
                      {dated.includes(queue) && (
                        <>
                          {' · '}
                          <time dateTime={row.at}>{date(row.at)}</time>
                        </>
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
            if (!parted || (at !== 0 && at !== answered)) return item;
            return [
              <li className="rows-part" key={at ? 'rest' : 'waiting'}>
                <h2>{at ? t.groupRest : t.groupWaiting}</h2>
              </li>,
              item,
            ];
          })}
        </ul>
      )}
      {rows?.length === 0 &&
        (narrowed ? (
          <Empty
            icon="search"
            title={t.noMatches}
            action={
              <button className="quiet" onClick={clear}>
                {t.clearFilters}
              </button>
            }
          />
        ) : queue !== 'all' ? (
          <Empty icon="check" title={t.noItems} />
        ) : active.role === 'owner' ? (
          <Empty
            icon="chat"
            title={t.empty}
            text={t.connectLine}
            action={
              <Link className="button quiet" href="/settings/channels">
                {t.channelsTitle}
              </Link>
            }
          />
        ) : (
          <Empty icon="chat" title={t.empty} />
        ))}
      {more && (
        <button className="quiet" disabled={busy} onClick={() => void showMore()}>
          {t.showMore}
        </button>
      )}
    </div>
  );
}

/** The place in the row says that it is a wait, so the eye gets the length and a reader the whole sentence. */
function WaitWords({ time }: { time: string }) {
  const [before, after] = useText().waitingFor.split('{time}');
  return (
    <>
      <span className="sr-only">{before}</span>
      {time}
      {after}
    </>
  );
}

const kinds: Record<keyof Filters, keyof typeof en> = {
  owner: 'handledBy',
  channel: 'channel',
  stage: 'stage',
  product: 'offeredItem',
  label: 'labels',
  pending: 'pendingOnly',
  replied: 'answeredOnly',
};
const without = (filters: Filters, key: keyof Filters) => {
  const { [key]: removed, ...rest } = filters;
  return rest;
};

/** What narrows the list, each with its own way out. Without them a narrowed list looks like an empty business. */
function ActiveFilters({
  filters,
  onChange,
  queue,
  onQueue,
  empty,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  queue: QueueName;
  onQueue: (queue: QueueName) => void;
  /** Nothing matches. The words below the chips then carry the button that clears them all. */
  empty: boolean;
}) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const channelName = useChannelName();
  const stages = useStages();
  const names: Record<keyof Filters, (value: string) => string | undefined> = {
    owner: (id) =>
      id === 'none' ? t.sharedQueue : snapshot.colleagues.find(({ user_id }) => user_id === id)?.name,
    channel: channelName,
    stage: (key) => stages.options(key).find(({ value }) => value === key)?.name,
    product: (id) => snapshot.products.find((item) => item.id === id)?.name,
    label: () => undefined,
    pending: () => t.pendingOnly,
    replied: () => t.answeredOnly,
  };
  const chosen = (Object.keys(filters) as (keyof Filters)[]).filter((key) => filters[key]);
  const chips = (labelName?: string) => (
    <FilterChips
      items={[
        ...(isQuick(queue)
          ? []
          : [{ id: 'queue', name: t[queueLabels[queue]], onRemove: () => onQueue('all') }]),
        ...chosen.map((key) => ({
          id: key,
          // A colleague or an item that is gone has no name here any more, so the filter names its kind.
          name: (key === 'label' ? labelName : names[key](filters[key]!)) ?? t[kinds[key]],
          onRemove: () => onChange(without(filters, key)),
        })),
      ]}
    >
      {chosen.length > 1 && !empty && (
        <button type="button" className="text" onClick={() => onChange({})}>
          {t.clearChoices}
        </button>
      )}
    </FilterChips>
  );
  // Labels are asked for only when one of them is a filter.
  return filters.label ? <LabelNamed id={filters.label}>{chips}</LabelNamed> : chips();
}

function LabelNamed({ id, children }: { id: string; children: (name?: string) => ReactNode }) {
  return children(useRecord<Labels>(labelsPath).value?.rows.find((label) => label.id === id)?.name);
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
  const { counts } = snapshot;
  const number = new Intl.NumberFormat(locale);
  const count = Object.keys(filters).length + (isQuick(queue) ? 0 : 1);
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
    const rest = without(filters, key);
    setChosen('');
    onChange(value ? { ...rest, [key]: value } : rest);
  };

  return (
    <details
      className="fold is-quiet narrow"
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        setOpened(true);
        if (!views && !readOnly) void send();
      }}
    >
      {/* Beside the search only the drawing has room, and the words stay for whoever listens or points at it. */}
      <summary title={t.filters}>
        <Icon name="filter" size={20} />
        {t.filters}
        {count > 0 && ` (${number.format(count)})`}
        {count > 0 && (
          <span className="narrow-count" aria-hidden="true">
            {number.format(count)}
          </span>
        )}
      </summary>
      <div className="narrow-form">
        <label>
          {t.queue}
          <select value={queue} onChange={(event) => onQueue(event.target.value as QueueName)}>
            {(Object.keys(queueLabels) as QueueName[]).map((name) => (
              <option key={name} value={name}>
                {t[queueLabels[name]]}
                {name !== 'all' && name !== 'leads' && counts ? ` (${number.format(counts[name])})` : ''}
              </option>
            ))}
          </select>
        </label>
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
