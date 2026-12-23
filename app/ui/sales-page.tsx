'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Repairs } from '../../src/repair';
import type { DealRow, SalesOverview } from '../../src/sales';
import { stageLabels } from '../stages';
import { Board, DealMoney, Late } from './board';
import { useList, useRecord } from './data';
import { Stage } from './deals';
import { Page } from './frame';
import { MoneyThread } from './money-thread';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const narrowing = ['owner', 'stage', 'product', 'from', 'through'] as const;
const known = [...narrowing, 'q', 'view'] as const;

/** The address holds every choice, so a view can be bookmarked or sent to a colleague. */
function useChoices() {
  const params = useSearchParams();
  const chosen = Object.fromEntries(known.map((name) => [name, params.get(name) ?? ''])) as Record<
    (typeof known)[number],
    string
  >;
  const choose = (change: Partial<typeof chosen>) => {
    const next = new URLSearchParams();
    for (const [name, value] of Object.entries({ ...chosen, ...change })) if (value) next.set(name, value);
    window.history.replaceState(null, '', next.size ? `?${next}` : window.location.pathname);
  };
  return { chosen, choose };
}

export function SalesPage() {
  const t = useText();
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices();
  const board = chosen.view === 'board';
  const list = useList<DealRow, SalesOverview>(
    `/api/sales?${new URLSearchParams({ ...chosen, view: board ? 'board' : 'list' })}`,
  );
  const reviews = ['owner', 'manager', 'finance'].includes(active.role);
  const narrowed = !!chosen.q || narrowing.some((name) => chosen[name]);

  // Totals stay on screen while a new filter loads, so the page does not jump.
  const last = useRef<{ view: string; page: SalesOverview }>(undefined);
  if (list.page) last.current = { view: chosen.view, page: list.page };
  const overview = list.page ?? last.current?.page;
  const settled = !!list.page || last.current?.view === chosen.view;

  return (
    <Page title={t.sales} note={t.salesNote}>
      {reviews && <ToReview />}
      {list.failed && (
        <div role="alert" className="row">
          <p>{t.loadError}</p>
          <button className="quiet" onClick={list.retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!overview && !list.failed && <ThreadLoader label={t.loading} />}
      {overview && (
        <>
          <MoneyThread overview={overview} />
          <section className="section" aria-label={t.offers} aria-busy={!list.page}>
            <Narrow people={overview.people} chosen={chosen} choose={choose} narrowed={narrowed} />
            {!settled ? (
              <ThreadLoader label={t.loading} />
            ) : board ? (
              <Board overview={overview} stage={chosen.stage} />
            ) : overview.rows.length ? (
              <DealList rows={overview.rows} />
            ) : (
              <p className="muted">{narrowed ? t.noDealsMatch : t.noDeals}</p>
            )}
            {!board && list.more && (
              <div>
                <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
                  {t.showMore}
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function ToReview() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value } = useRecord<Repairs>('/api/sales?view=repairs');
  const waiting = (value?.payments.length ?? 0) + (value?.issues.length ?? 0);
  return (
    <Link href="/sales/review" className={waiting ? 'setup-prompt' : 'line-link'}>
      <strong>{t.toReview}</strong>
      {waiting > 0 && <span>{fill(t.toReviewCount, { count: count(waiting) })}</span>}
    </Link>
  );
}

function Narrow({
  people,
  chosen,
  choose,
  narrowed,
}: {
  people: SalesOverview['people'];
  chosen: ReturnType<typeof useChoices>['chosen'];
  choose: ReturnType<typeof useChoices>['choose'];
  narrowed: boolean;
}) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [typed, setTyped] = useState(chosen.q);
  const latest = useRef(choose);
  latest.current = choose;
  useEffect(() => {
    if (typed.trim() === chosen.q) return;
    const timer = window.setTimeout(() => latest.current({ q: typed.trim() }), 250);
    return () => window.clearTimeout(timer);
  }, [typed, chosen.q]);
  const used = narrowing.filter((name) => chosen[name]).length;
  const board = chosen.view === 'board';
  return (
    <div className="stack tight">
      <div className="narrow">
        <label>
          {active.role === 'finance' ? t.dealName : t.searchDeals}
          <input
            type="search"
            value={typed}
            maxLength={140}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <div className="switch" role="group" aria-label={t.view}>
          <button aria-pressed={!board} onClick={() => choose({ view: '' })}>
            {t.asList}
          </button>
          <button aria-pressed={board} onClick={() => choose({ view: 'board' })}>
            {t.asBoard}
          </button>
        </div>
      </div>
      <details>
        <summary>
          {t.dealFilters}
          {used > 0 && ` (${count(used)})`}
        </summary>
        <div className="fields">
          {people.length > 0 && (
            <label>
              {t.handledBy}
              <select value={chosen.owner} onChange={(event) => choose({ owner: event.target.value })}>
                <option value="">{t.anyone}</option>
                <option value="none">{t.nobody}</option>
                {people.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t.stage}
            <select value={chosen.stage} onChange={(event) => choose({ stage: event.target.value })}>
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
          {snapshot.products.length > 0 && (
            <label>
              {t.offeredItem}
              <select value={chosen.product} onChange={(event) => choose({ product: event.target.value })}>
                <option value="">{t.anyItem}</option>
                {snapshot.products.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t.openedFrom}
            <input
              type="date"
              value={chosen.from}
              max={chosen.through || undefined}
              onChange={(event) => choose({ from: event.target.value })}
            />
          </label>
          <label>
            {t.openedUntil}
            <input
              type="date"
              value={chosen.through}
              min={chosen.from || undefined}
              onChange={(event) => choose({ through: event.target.value })}
            />
          </label>
        </div>
      </details>
      {narrowed && (
        <div>
          <button
            className="text"
            onClick={() => {
              setTyped('');
              choose({ owner: '', stage: '', product: '', from: '', through: '', q: '' });
            }}
          >
            {t.clearChoices}
          </button>
        </div>
      )}
    </div>
  );
}

function DealList({ rows }: { rows: DealRow[] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return (
    <ul className="lines">
      {rows.map((deal) => {
        const about = (
          <>
            <span className="stack tight">
              <strong dir="auto">{deal.name}</strong>
              <span className="small muted">
                {deal.customer && (
                  <>
                    <bdi>{deal.customer}</bdi> ·{' '}
                  </>
                )}
                <span className={deal.owner ? undefined : 'unowned'}>
                  <bdi>{deal.owner ?? t.nobody}</bdi>
                </span>{' '}
                · {date(deal.at)}
              </span>
              {deal.late && <Late />}
            </span>
            <span className="deal-sum">
              <Stage stage={deal.stage} />
              <DealMoney deal={deal} />
            </span>
          </>
        );
        return (
          <li key={deal.id}>
            {active.role === 'finance' ? (
              <div className="line">{about}</div>
            ) : (
              <Link
                className="line"
                href={conversationLink(deal.conversation, 'all', deal.id)}
                prefetch={false}
              >
                {about}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
