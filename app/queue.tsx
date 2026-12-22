'use client';

import { useEffect, useState } from 'react';
import type { InboxRow, Queue as QueueName, ViewFilters } from '../src/inbox';
import type { SavedView } from '../src/saved-views';
import type { Snapshot } from '../src/workspace';
import { ar, en } from './language';
import { stageLabels } from './stages';

type Page = { scope: string; rows: InboxRow[]; next: string | null };
type Filters = Omit<ViewFilters, 'queue' | 'q'>;

export default function Queue({
  snapshot,
  locale,
  queue,
  selected,
  search = true,
  phones = false,
  onOpen,
}: {
  snapshot: Snapshot & { active: NonNullable<Snapshot['active']> };
  locale: 'en' | 'ar';
  queue: QueueName;
  selected?: { conversation: string; opportunity: string };
  search?: boolean;
  phones?: boolean;
  onOpen: (row: InboxRow) => void;
}) {
  const t = locale === 'ar' ? ar : en;
  const workspace = snapshot.active.id;
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState<Page>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams({ queue, ...(q && { q }), ...filters }).toString();
  const scope = `${workspace}?${params}`;
  const current = page?.scope === scope ? page : undefined;
  const narrowed = !!q || Object.keys(filters).length > 0;

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(typed.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(`/api/inbox?${params}`, {
      headers: { 'x-workspace': workspace },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('inbox');
        const loaded: Omit<Page, 'scope'> = await response.json();
        if (!controller.signal.aborted) setPage({ scope, ...loaded });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
    // A new snapshot means a reply, task or refresh changed the queue.
  }, [params, scope, workspace, snapshot, attempt]);

  async function more() {
    if (!current?.next) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/inbox?${params}&cursor=${encodeURIComponent(current.next)}`, {
        headers: { 'x-workspace': workspace },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('inbox');
      const loaded: Omit<Page, 'scope'> = await response.json();
      setPage((shown) =>
        shown?.scope === scope && shown.next === current.next
          ? { scope, rows: [...shown.rows, ...loaded.rows], next: loaded.next }
          : shown,
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const clear = () => {
    setTyped('');
    setQ('');
    setFilters({});
  };

  return (
    <>
      {search && (
        <>
          <label>
            {t.search}
            <input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} />
          </label>
          <Narrow
            key={workspace}
            snapshot={snapshot}
            locale={locale}
            filters={filters}
            onChange={setFilters}
          />
        </>
      )}
      {failed && (
        <div role="alert" className="stack">
          <p className="notice warning">{t.queueError}</p>
          <button className="quiet" onClick={() => setAttempt((count) => count + 1)}>
            {t.retry}
          </button>
        </div>
      )}
      {!current && !failed && (
        <p className="muted" role="status">
          {t.queueLoading}
        </p>
      )}
      {current?.rows.map((row) => (
        <button
          key={row.key}
          className="thread-link"
          aria-pressed={
            selected &&
            row.conversation === selected.conversation &&
            (!row.opportunity || row.opportunity === selected.opportunity)
          }
          onClick={() => onOpen(row)}
        >
          <strong>{row.name}</strong>
          {phones ? (
            row.phone && (
              <span dir="ltr" className="phone muted">
                {row.phone}
              </span>
            )
          ) : (
            <span className="muted" dir="auto">
              {row.detail}
            </span>
          )}
          {row.opportunity && queue !== 'awaiting' && (
            <time className="muted" dateTime={row.at}>
              {new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: snapshot.active.time_zone,
              }).format(new Date(row.at))}
            </time>
          )}
        </button>
      ))}
      {current?.rows.length === 0 &&
        (narrowed ? (
          <div className="stack">
            <p className="muted">{t.noMatches}</p>
            <button className="quiet" onClick={clear}>
              {t.clearFilters}
            </button>
          </div>
        ) : (
          <p className="muted">{queue === 'all' ? t.empty : t.noItems}</p>
        ))}
      {current?.next && (
        <button className="quiet" disabled={busy} onClick={() => void more()}>
          {t.showMore}
        </button>
      )}
    </>
  );
}

function Narrow({
  snapshot,
  locale,
  filters,
  onChange,
}: {
  snapshot: Snapshot & { active: NonNullable<Snapshot['active']> };
  locale: 'en' | 'ar';
  filters: Filters;
  onChange: (filters: Filters) => void;
}) {
  const t = locale === 'ar' ? ar : en;
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<SavedView[]>();
  const [chosen, setChosen] = useState('');
  const [notice, setNotice] = useState<'viewError' | 'viewLimit' | 'viewSaved' | 'viewRemoved'>();
  const [busy, setBusy] = useState(false);
  const { active, staff, products, channels, conversations } = snapshot;
  const count = Object.keys(filters).length;
  const view = views?.find(({ id }) => id === chosen);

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
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open && !views) void send();
      }}
    >
      <summary>
        {t.filters}
        {count > 0 && ` (${new Intl.NumberFormat(locale).format(count)})`}
      </summary>
      {open && conversations && (
        <div className="stack">
          {views && views.length > 0 && (
            <label>
              {t.savedView}
              <select
                value={chosen}
                onChange={(event) => {
                  const next = views.find(({ id }) => id === event.target.value);
                  setChosen(event.target.value);
                  if (next) {
                    const { queue, q, ...rest } = next.filters;
                    onChange(rest);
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
          {staff.length > 1 && (
            <label>
              {t.handledBy}
              <select value={filters.owner ?? ''} onChange={(event) => pick('owner', event.target.value)}>
                <option value="">{t.anyone}</option>
                {staff
                  .filter(({ role }) => role !== 'finance')
                  .map((person) => (
                    <option key={person.user_id} value={person.user_id}>
                      {person.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {channels.length > 1 && (
            <label>
              {t.channel}
              <select value={filters.channel ?? ''} onChange={(event) => pick('channel', event.target.value)}>
                <option value="">{t.anyChannel}</option>
                {channels.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t.stage}
            <select value={filters.stage ?? ''} onChange={(event) => pick('stage', event.target.value)}>
              <option value="">{t.anyStage}</option>
              {Object.entries(stageLabels)
                .filter(
                  ([stage]) => !['Active', 'Fulfilled'].includes(stage) || stage === active.completion_stage,
                )
                .map(([stage, label]) => (
                  <option key={stage} value={stage}>
                    {t[label]}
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
          <label className="toggle">
            <input
              type="checkbox"
              checked={filters.pending === '1'}
              onChange={(event) => pick('pending', event.target.checked ? '1' : '')}
            />
            {t.pendingOnly}
          </label>
          {count > 0 && !view && (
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
                  filters,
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
              {['owner', 'manager'].includes(active.role) && (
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
          {notice && (
            <p
              className={notice === 'viewError' || notice === 'viewLimit' ? 'notice warning' : 'notice'}
              role="status"
            >
              {t[notice]}
            </p>
          )}
        </div>
      )}
    </details>
  );
}
