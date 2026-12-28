'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ResultPage as Listed, ResultRecord } from '../../../src/reports/results';
import type { SavedPage } from '../../../src/reports/saved';
import type { TargetOrderPage } from '../../../src/reports/target-orders';
import { figureLabels } from '../../../src/reports/words';
import { useList } from '../data';
import { Empty } from '../empty';
import { LoadFault } from '../load-fault';
import { fill, useChannelName, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { State } from '../toolbar';
import { Applied, Block, Face, useDays } from './frame';
import { ResultPage } from './result-period';

type Known = keyof typeof figureLabels;

/** Exactly the conversations, orders or follow-ups that one figure counts. */
export function ResultList() {
  const t = useText();
  const params = useSearchParams();
  const figure = params.get('figure') ?? '';
  const known = Object.hasOwn(figureLabels, figure);
  const saved = params.get('snapshot');
  const aimed = params.get('of') === 'targets';
  const person = params.get('person');
  const asked = new URLSearchParams(params);
  for (const name of ['back', 'on', 'of']) asked.delete(name);
  const kept = new URLSearchParams(asked);
  for (const name of ['figure', 'person']) kept.delete(name);
  const on = new URLSearchParams(
    Object.entries({ day: params.get('on'), channel: params.get('channel') }).flatMap(([name, value]) =>
      value ? [[name, value]] : [],
    ),
  );
  const back = aimed
    ? `/sales/targets?${new URLSearchParams({ period: params.get('period') ?? '', day: params.get('day') ?? '' })}`
    : saved
      ? `/overview/results/saved?${on}`
      : `/overview/results${params.get('back') === 'person' && person ? `/${encodeURIComponent(person)}` : ''}?${kept}`;
  return (
    <ResultPage
      sales={aimed}
      title={known ? t[figureLabels[figure as Known]] : t.resTitle}
      back={{ href: back, label: t.recBack }}
    >
      {known ? (
        <Rows
          key={asked.toString()}
          figure={figure as Known}
          path={`/api/reports/${aimed ? 'target-list' : saved ? 'saved-list' : 'results-list'}?${asked}`}
          params={params}
        />
      ) : (
        <Empty icon="search" title={t.recNone} />
      )}
    </ResultPage>
  );
}

type Shown = Listed | SavedPage | TargetOrderPage;
const isSaved = (page: Shown): page is SavedPage => 'side' in page;

function Rows({ figure, path, params }: { figure: Known; path: string; params: URLSearchParams }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const channelName = useChannelName();
  const day = useDays();
  const { rows, page, more, busy, failed, retry, showMore } = useList<ResultRecord, Shown>(path);
  const person = params.get('person');
  const channel = params.get('channel');
  const currency = params.get('currency');
  const span = (from: string, through: string) =>
    from === through ? day(from) : fill(t.repSpan, { from: day(from), through: day(through) });
  const about: [string, string][] = page
    ? [
        ...(isSaved(page)
          ? ([
              [t.repPeriod, day(page.day)],
              page.side === 'original'
                ? [t.resOriginal, date(page.savedAt)]
                : [t.resPresent, date(new Date().toISOString())],
            ] as [string, string][])
          : ([
              [
                t.repPeriod,
                page.period === 'shift' ? `${t.resShift} · ${day(page.from)}` : span(page.from, page.through),
              ],
            ] as [string, string][])),
        ...(person ? [[t.repPerson, page.person ?? t.repNobody] as [string, string]] : []),
        ...('team' in page && page.team ? [[t.repTeam, page.team] as [string, string]] : []),
        ...(channel ? [[t.channel, channelName(channel)] as [string, string]] : []),
        ...(currency ? [[t.repCurrency, currency] as [string, string]] : []),
      ]
    : [];
  return (
    <>
      <Applied facts={about}>
        {page && <strong>{fill(t.recTotal, { count: count(page.total) })}</strong>}
      </Applied>
      {failed && <LoadFault label={t.repLoadError} onRetry={retry} />}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {page && rows && (
        <Block label={t[figureLabels[figure]]}>
          {rows.length ? (
            <ul className="lines records">
              {rows.map((row) => (
                <li key={row.id}>
                  {row.conversation_id ? (
                    <Link className="line" href={conversationLink(row.conversation_id)} prefetch={false}>
                      <Row row={row} />
                    </Link>
                  ) : (
                    <div className="line">
                      <Row row={row} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="search" title={t.recNone} />
          )}
          {more && (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </Block>
      )}
    </>
  );
}

function Row({ row }: { row: ResultRecord }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money, wait } = useFormats(active.time_zone);
  const waited = row.seconds !== null && fill(t.recWaited, { time: wait(row.seconds) });
  return (
    <>
      <Face name={row.customer} />
      <span className="stack tight">
        <strong className={row.customer === null ? 'muted' : undefined}>
          <bdi>{row.customer ?? t.resHidden}</bdi>
        </strong>
        {row.label && (
          <span className="clipped">
            <bdi>{row.label}</bdi>
          </span>
        )}
        <span className="small muted">
          {date(row.at)}
          {row.staff && (
            <>
              {' · '}
              <bdi>{row.staff}</bdi>
            </>
          )}
        </span>
      </span>
      <span className="deal-sum">
        {row.amount !== null && row.currency && (
          <bdi>
            <strong>{money(row.amount - (row.refunded ?? 0), row.currency)}</strong>
          </bdi>
        )}
        {!!row.refunded && row.currency && (
          <span className="small muted">
            {fill(t.afterRefunds, { amount: money(row.refunded, row.currency) })}
          </span>
        )}
        {row.kind === 'unanswered' ? (
          <>
            <State tone="bad">{t.resUnanswered}</State>
            {/* Outside working hours no time counts, and a nought would read as an answer that came at once. */}
            {!!row.seconds && <span className="small muted">{waited}</span>}
          </>
        ) : row.kind === 'late' ? (
          <State tone="wait">{waited}</State>
        ) : (
          waited && <span>{waited}</span>
        )}
      </span>
    </>
  );
}
