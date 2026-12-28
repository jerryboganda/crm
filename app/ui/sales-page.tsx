'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { can } from '../../src/permissions';
import type { Repairs } from '../../src/repair';
import { journeyLabels } from '../../src/reports/words';
import type { DealRow, SalesOverview } from '../../src/sales';
import { Board, DealMoney, DealTrail, DealWho, Late, LeftOut } from './board';
import { useChoices } from './choices';
import { shortDate } from './clock';
import { useList, useRecord } from './data';
import { Stage } from './deals';
import { Empty, Skeleton } from './empty';
import { Export } from './export';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { MoneyThread } from './money-thread';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useDays } from './reports/frame';
import { OwnersWaiting } from './sale-owners';
import { useFormats, useWorkspace } from './session';
import { FilterChips, SearchBox, Segmented } from './toolbar';
import { useStages } from './use-stages';

const narrowing = ['owner', 'stage', 'product', 'source', 'followup', 'from', 'through'] as const;
const known = [...narrowing, 'q', 'view'] as const;

type Choices = ReturnType<typeof useChoices<(typeof known)[number]>>;

/** Whoever confirms payments also learns how many wait. Nobody else asks for that. */
export function SalesPage() {
  const { active } = useWorkspace();
  return can(active, 'verify_payments') ? <WithReview /> : <Everything />;
}

function WithReview() {
  const { value } = useRecord<Repairs>('/api/sales?view=repairs');
  return (
    <Everything review={value ? value.claims.length + value.payments.length + value.issues.length : 0} />
  );
}

function Everything({ review }: { review?: number }) {
  const t = useText();
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(known);
  const board = chosen.view === 'board';
  const list = useList<DealRow, SalesOverview>(
    `/api/sales?${new URLSearchParams({ ...chosen, view: board ? 'board' : 'list' })}`,
  );
  const narrowed = !!chosen.q || narrowing.some((name) => chosen[name]);

  // Totals stay on screen while a new filter loads, so the page does not jump.
  const last = useRef<{ view: string; page: SalesOverview; rows: DealRow[] }>(undefined);
  if (list.page) last.current = { view: chosen.view, page: list.page, rows: list.rows ?? [] };
  const overview = list.page ?? last.current?.page;
  const rows = (list.page && list.rows) ?? last.current?.rows ?? [];
  const settled = !!list.page || last.current?.view === chosen.view;
  const none = settled && !rows.length && !narrowed;
  const [typed, setTyped] = useState(chosen.q);
  const clear = (
    <button
      className="text"
      onClick={() => {
        setTyped('');
        choose({ q: '', ...Object.fromEntries(narrowing.map((name) => [name, ''])) });
      }}
    >
      {t.clearChoices}
    </button>
  );
  // It stands after the filters in force. A search alone has none, so an empty list offers it as its one action.
  const searchOnly = narrowed && !narrowing.some((name) => chosen[name]);
  const emptied = settled && !board && !rows.length;

  return (
    <Page
      title={t.sales}
      note={t.salesNote}
      actions={
        <div className="actions">
          {review === 0 && (
            <Link className="button quiet" href="/sales/review">
              <Icon name="check" size={20} />
              {t.toReview}
            </Link>
          )}
          {active.role !== 'support' && (
            <Link className="button quiet" href="/sales/targets">
              <Icon name="target" size={20} />
              {t.targetsLink}
            </Link>
          )}
          {active.role !== 'support' && active.role !== 'finance' && (
            <Link className="button quiet" href="/overview/results">
              <Icon name="chart" size={20} />
              {active.role === 'agent' ? t.resMine : t.resTitle}
            </Link>
          )}
          {can(active, 'export_data') && (
            <Link className="button quiet" href="/downloads">
              <Icon name="download" size={20} />
              {t.filesTitle}
            </Link>
          )}
        </div>
      }
    >
      <div className="waits-row">
        {!!review && <ToReview waiting={review} />}
        {(active.role === 'owner' || active.role === 'manager') && <OwnersWaiting />}
      </div>
      {list.failed && <LoadFault label={t.loadError} onRetry={list.retry} />}
      {!overview && !list.failed && (
        <div className="panel">
          <Skeleton rows={6} label={t.loading} />
        </div>
      )}
      {overview && (
        <>
          {(overview.money.length > 0 || !(none || narrowed)) && (
            <div className="panel">
              <MoneyThread overview={overview} />
            </div>
          )}
          <section className="section" aria-label={t.offers} aria-busy={!list.page}>
            {!(none && !board) && (
              <Narrow
                people={overview.people}
                chosen={chosen}
                choose={choose}
                typed={typed}
                setTyped={setTyped}
                clear={clear}
                loose={searchOnly && !emptied}
                file={
                  <Export
                    kind="deals"
                    query={
                      new URLSearchParams([...narrowing, 'q' as const].map((name) => [name, chosen[name]]))
                    }
                  />
                }
              />
            )}
            {!settled ? (
              <div className="panel">
                <Skeleton rows={6} label={t.loading} />
              </div>
            ) : board ? (
              <Board overview={overview} stage={chosen.stage} />
            ) : (
              <div className="panel people">
                {!list.page && <i className="passing" aria-hidden="true" />}
                {rows.length ? (
                  <DealList rows={rows} />
                ) : narrowed ? (
                  <Empty icon="search" title={t.noDealsMatch} action={searchOnly && clear} />
                ) : (
                  <Empty
                    icon="sales"
                    title={t.noDealsTitle}
                    text={t.noDealsText}
                    action={
                      active.role !== 'finance' && (
                        <Link className="button quiet" href="/inbox">
                          <Icon name="inbox" size={20} />
                          {t.inbox}
                        </Link>
                      )
                    }
                  />
                )}
                {list.more && (
                  <button
                    className="quiet show-more"
                    disabled={list.busy}
                    onClick={() => void list.showMore()}
                  >
                    {t.showMore}
                  </button>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function ToReview({ waiting }: { waiting: number }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <Link href="/sales/review" className="setup-prompt waits">
      <span className="sign is-signal">
        <Icon name="coins" />
      </span>
      <strong>{t.toReview}</strong>
      <span>{fill(t.toReviewCount, { count: count(waiting) })}</span>
      <Icon name="chevron" size={20} />
    </Link>
  );
}

function Narrow({
  people,
  chosen,
  choose,
  typed,
  setTyped,
  clear,
  loose,
  file,
}: {
  people: SalesOverview['people'];
  chosen: Choices['chosen'];
  choose: Choices['choose'];
  typed: string;
  setTyped: (typed: string) => void;
  /** The button that takes every filter and the search away. */
  clear: ReactNode;
  /** It stands alone, because no filter does. */
  loose: boolean;
  /** Takes the list away under these same filters. */
  file: ReactNode;
}) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const day = useDays();
  const stages = useStages();
  const latest = useRef(choose);
  latest.current = choose;
  useEffect(() => {
    if (typed.trim() === chosen.q) return;
    const timer = window.setTimeout(() => latest.current({ q: typed.trim() }), 250);
    return () => window.clearTimeout(timer);
  }, [typed, chosen.q]);
  const board = chosen.view === 'board';
  // An address can hold anything, and a broken day must not take the page with it.
  const written = (at: string) => (Number.isNaN(Date.parse(`${at}T00:00:00Z`)) ? at : day(at));
  const names: Record<(typeof narrowing)[number], string | undefined> = {
    owner: chosen.owner === 'none' ? t.nobody : people.find(({ id }) => id === chosen.owner)?.name,
    stage: stages.options(chosen.stage).find(({ value }) => value === chosen.stage)?.name,
    product: snapshot.products.find(({ id }) => id === chosen.product)?.name,
    source: journeyLabels[chosen.source as keyof typeof journeyLabels]
      ? t[journeyLabels[chosen.source as keyof typeof journeyLabels]]
      : undefined,
    followup: t.repIdle,
    from: `${t.openedFrom} ${written(chosen.from)}`,
    through: `${t.openedUntil} ${written(chosen.through)}`,
  };
  const used = narrowing.filter((name) => chosen[name]);
  const select = (
    name: (typeof narrowing)[number],
    label: string,
    any: string,
    options: { value: string; name: string }[],
  ) => (
    <label>
      {label}
      <select value={chosen[name]} onChange={(event) => choose({ [name]: event.target.value })}>
        <option value="">{any}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="stack tight">
      <div className="toolbar people-tools">
        <SearchBox
          label={active.role === 'finance' ? t.searchOrders : t.searchDeals}
          placeholder={active.role === 'finance' ? t.searchOrders : t.searchShort}
          value={typed}
          onChange={(value) => setTyped(value.slice(0, 140))}
        />
        <Segmented
          label={t.view}
          value={board ? 'board' : 'list'}
          options={[
            { value: 'list', label: t.asList },
            { value: 'board', label: t.asBoard },
          ]}
          onChange={(value) => choose({ view: value === 'board' ? value : '' })}
        />
        <Fold icon="filter" label={`${t.dealFilters}${used.length ? ` (${count(used.length)})` : ''}`}>
          <div className="panel filter-groups">
            <div role="group" aria-label={t.filterWho}>
              <p>{t.filterWho}</p>
              {people.length > 0 &&
                select('owner', t.dealOwner, t.anyone, [
                  { value: 'none', name: t.nobody },
                  ...people.map(({ id, name }) => ({ value: id, name })),
                ])}
              {snapshot.products.length > 0 &&
                select(
                  'product',
                  t.repByItem,
                  t.anyItem,
                  snapshot.products.map(({ id, name }) => ({ value: id, name })),
                )}
              {select(
                'source',
                t.repSource,
                t.repAnySource,
                Object.entries(journeyLabels).map(([value, label]) => ({ value, name: t[label] })),
              )}
            </div>
            <div role="group" aria-label={t.filterWhere}>
              <p>{t.filterWhere}</p>
              {select('stage', t.stage, t.anyStage, stages.options(chosen.stage))}
              {select('followup', t.dealNext, t.dealsAnyPlan, [{ value: 'none', name: t.repIdle }])}
            </div>
            <div role="group" aria-label={t.filterWhen}>
              <p>{t.filterWhen}</p>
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
          </div>
        </Fold>
        {file}
      </div>
      <FilterChips
        items={used.map((name) => ({
          id: name,
          name: names[name] || chosen[name],
          onRemove: () => choose({ [name]: '' }),
        }))}
      >
        {clear}
      </FilterChips>
      {loose && <div>{clear}</div>}
    </div>
  );
}

function DealList({ rows }: { rows: DealRow[] }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return (
    <ul className="lines">
      {rows.map((deal) => {
        const about = (
          <>
            <span className="deal-who">
              <strong>
                <bdi>{deal.name}</bdi>
              </strong>
              <DealWho deal={deal}>
                <time dateTime={deal.at} title={date(deal.at)}>
                  {fill(t.dealOpened, { time: shortDate(deal.at, active.time_zone, locale) })}
                </time>
              </DealWho>
              {deal.excluded && <LeftOut as={deal.excluded} />}
              {deal.late && <Late />}
            </span>
            <span className="deal-trail">
              <DealTrail deal={deal} />
            </span>
            <span className="deal-sum">
              <Stage stage={deal.stage} id={deal.stageId} />
              <DealMoney deal={deal} />
            </span>
          </>
        );
        return (
          <li key={deal.id}>
            {active.role === 'finance' ? (
              <div className="line deal-row">{about}</div>
            ) : (
              <Link
                className="line deal-row"
                href={conversationLink(deal.conversation, 'all', deal.id)}
                prefetch={false}
              >
                {about}
                <Icon name="chevron" size={18} />
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
