'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { Measure, RecordPage, ReportRecord } from '../../../src/reports/records';
import type { en } from '../../language';
import { useList } from '../data';
import { Page } from '../frame';
import { lossReasons } from '../moves';
import { fill, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { useDays, useFilterLists } from './frame';

const labels: Record<Measure, keyof typeof en> = {
  enquiries: 'newEnquiries',
  replies: 'repAnswered',
  handovers: 'recHandovers',
  waiting: 'repWaiting',
  opportunities: 'repOpportunities',
  qualified: 'repQualified',
  excluded: 'repLeftOut',
  converted: 'recConverted',
  provisional: 'recProvisional',
  orders: 'repPaidOrders',
  renewals: 'renewals',
  topups: 'topUps',
  repeats: 'repRepeat',
  refunds: 'recRefunds',
  advertised: 'recAdvertised',
  followups: 'repFollowups',
  overdue: 'repOverdue',
  lost: 'repLostTotal',
  reopened: 'recReopened',
  recovered: 'recRecovered',
  sent: 'recSent',
  judged: 'recJudged',
  wrong: 'recWrong',
  asked: 'recAsked',
  answered: 'recAnswered',
  positive: 'recPositive',
  poor: 'repPoor',
};
/** Why a sale was lost, or why an opportunity is left out of conversion. */
const reasons: Record<string, keyof typeof en> = {
  ...lossReasons,
  duplicate: 'aDuplicate',
  support: 'aSupportMatter',
};
/** These count what is open now, whatever period the report covers. */
const now: Measure[] = ['waiting', 'overdue'];
const reports = ['team', 'campaigns', 'losses'];

export function RecordList() {
  const t = useText();
  const { active } = useWorkspace();
  const params = useSearchParams();
  const measure = params.get('measure') ?? '';
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.overview}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return Object.hasOwn(labels, measure) ? (
    <Records key={params.toString()} measure={measure as Measure} params={params} />
  ) : (
    <Page title={t.overview}>
      <p>{t.recNone}</p>
      <Link className="line-link" href="/overview">
        {t.recBack}
      </Link>
    </Page>
  );
}

function Records({ measure, params }: { measure: Measure; params: URLSearchParams }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const day = useDays();
  const lists = useFilterLists();
  const asked = new URLSearchParams(params);
  asked.delete('back');
  const list = useList<ReportRecord, RecordPage>(`/api/reports/records?${asked}`);
  const { page, rows } = list;

  const back = params.get('back') ?? '';
  const [from, through] = [params.get('from'), params.get('through')];
  const kept = new URLSearchParams();
  if (from && through)
    for (const [name, value] of Object.entries({ days: 'own', from, through })) kept.set(name, value);
  const reason = params.get('reason');
  const applied = [
    ...lists.flatMap(({ name, label, options }) => {
      const value = params.get(name);
      const known = options.find(([id]) => id === value)?.[1];
      // A channel is stored by its name. Anything else is an id, which says nothing to a reader.
      return value ? [[t[label], known ?? (name === 'channel' ? value : t.repGone)]] : [];
    }),
    ...(reason ? [[t.lossReason, lossReasons[reason] ? t[lossReasons[reason]] : reason]] : []),
    ...(params.get('currency') ? [[t.repCurrency, params.get('currency')!]] : []),
  ];

  return (
    <Page
      title={t[labels[measure]]}
      note={
        !now.includes(measure) &&
        from &&
        through &&
        fill(t.repSpan, { from: day(from), through: day(through) })
      }
      actions={
        <Link className="line-link" href={`/overview${reports.includes(back) ? `/${back}` : ''}?${kept}`}>
          {t.recBack}
        </Link>
      }
    >
      {applied.length > 0 && (
        <dl className="facts">
          {applied.map(([label, value]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {list.failed && (
        <div role="alert" className="row">
          <p>{t.repLoadError}</p>
          <button className="quiet" onClick={list.retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!rows && !list.failed && <ThreadLoader label={t.loading} />}
      {page && rows && (
        <section className="section" aria-label={t[labels[measure]]}>
          {rows.length ? (
            <>
              <p className="muted">{fill(t.recTotal, { count: count(page.total) })}</p>
              <ul className="lines">
                {rows.map((row) => (
                  <Row key={row.id} row={row} measure={measure} />
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">{t.recNone}</p>
          )}
          {list.more && (
            <div>
              <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}

function Row({ row, measure }: { row: ReportRecord; measure: Measure }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money, wait } = useFormats(active.time_zone);
  const why = row.reason && Object.hasOwn(reasons, row.reason) ? t[reasons[row.reason]] : undefined;
  return (
    <li>
      <Link
        className="line"
        href={conversationLink(row.conversation_id, 'all', row.deal_id)}
        prefetch={false}
      >
        <span className="stack tight">
          <strong>
            <bdi>{row.customer}</bdi>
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
          {row.seconds !== null && (
            <span className={measure === 'waiting' ? 'is-late' : undefined}>
              {fill(t.recWaited, { time: wait(row.seconds) })}
            </span>
          )}
          {row.score !== null && <span>{fill(t.recScore, { score: String(row.score) })}</span>}
          {why && <span>{why}</span>}
        </span>
      </Link>
    </li>
  );
}
