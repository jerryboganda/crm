'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { Overview, StaffRow } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { en } from '../../language';
import * as m from 'motion/react-m';
import { Empty } from '../empty';
import { Fold } from '../fold';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { ShareBar } from '../toolbar';
import {
  Block,
  Face,
  ReportPage,
  ReportStatus,
  useRecordsLink,
  useReport,
  useReportQuery,
  useShare,
  type ReportQuery,
} from './frame';

type Totals = Omit<StaffRow, 'staffId' | 'staffName' | 'meanSeconds'>;
type Column = {
  label: keyof typeof en;
  /** The list behind the number. */
  measure: Measure;
  /** What to sort by. Null sorts last whichever way the column runs. */
  rank: (row: Totals) => number | null;
  show: (row: Totals) => ReactNode;
};

/** What belongs together under one heading: how many of the columns each group holds. */
const groups = [
  { label: 'repGroupReplies', columns: 3 },
  { label: 'repGroupSales', columns: 6 },
  { label: 'repGroupQuality', columns: 2 },
] as const;
/** More rows than this would all have to be measured before they could move. */
const moving = 30;

const shareOf = (part: number, whole: number) => (whole ? part / whole : null);

export function TeamReport() {
  const narrow = useReportQuery();
  return (
    <ReportPage narrow={narrow}>
      <Team narrow={narrow} />
    </ReportPage>
  );
}

function Team({ narrow }: { narrow: ReportQuery }) {
  const t = useText();
  const { value, current, failed, look } = useReport<Overview>(
    narrow.valid ? `/api/reports/overview?${narrow.query}` : null,
  );
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          <Block label={t.repTeam}>
            {value.staff.length ? (
              <>
                <Results report={value} narrow={narrow} />
                <p className="hint">{t.repAsideHelp}</p>
              </>
            ) : (
              <Empty icon="users" title={t.repNoTeamWork} />
            )}
          </Block>
          <Fold label={t.repHow} icon="chevron" look="text">
            <ul className="method">
              <li>{t.repHowCredit}</li>
              <li>{t.repHowReply}</li>
              <li>{t.repHowConversion}</li>
            </ul>
          </Fold>
        </div>
      )}
    </>
  );
}

function Results({ report, narrow }: { report: Overview; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money, wait } = useFormats(active.time_zone);
  const share = useShare();
  const records = useRecordsLink(narrow);
  const [{ by, up }, setOrder] = useState<{ by: number; up: boolean }>({ by: 7, up: false });
  const none = <span className="muted">{t.repNone}</span>;
  const columns: Column[] = [
    {
      label: 'repFirstReplies',
      measure: 'replies',
      rank: ({ replies }) => replies,
      show: ({ replies }) => count(replies),
    },
    {
      label: 'repWait',
      measure: 'replies',
      rank: ({ medianSeconds }) => medianSeconds,
      show: ({ medianSeconds }) => (medianSeconds === null ? none : wait(medianSeconds)),
    },
    {
      label: 'repWaitingNow',
      measure: 'waiting',
      rank: ({ unanswered }) => unanswered,
      show: ({ unanswered }) => count(unanswered),
    },
    {
      label: 'repConversion',
      measure: 'qualified',
      rank: ({ converted, qualified }) => shareOf(converted, qualified),
      show: ({ converted, qualified }) =>
        qualified ? (
          <>
            {share(converted, qualified)}{' '}
            <span className="small muted">
              <bdi>
                {count(converted)}/{count(qualified)}
              </bdi>
            </span>
          </>
        ) : (
          none
        ),
    },
    {
      label: 'repAside',
      measure: 'excluded',
      rank: ({ excluded }) => excluded,
      show: ({ excluded }) => count(excluded),
    },
    {
      label: 'repPaidOrders',
      measure: 'orders',
      rank: ({ orders }) => orders,
      show: ({ orders }) => count(orders),
    },
    {
      label: 'repRepeatOrders',
      measure: 'repeats',
      rank: ({ repeatOrders }) => repeatOrders,
      show: ({ repeatOrders }) => count(repeatOrders),
    },
    {
      label: 'net',
      measure: 'orders',
      rank: ({ receipts }) => receipts.netMinor,
      show: ({ receipts }) => (
        <>
          <bdi>{money(receipts.netMinor, receipts.currency)}</bdi>
          {receipts.missing.length > 0 && (
            <span className="hint">{fill(t.repNoRate, { currencies: receipts.missing.join(', ') })}</span>
          )}
        </>
      ),
    },
    {
      label: 'repRefundedOrders',
      measure: 'refunds',
      rank: ({ refundedOrders }) => refundedOrders,
      show: ({ refundedOrders }) => count(refundedOrders),
    },
    {
      label: 'repGoodReplies',
      measure: 'judged',
      rank: ({ quality }) => shareOf(quality.judged - quality.wrong, quality.judged),
      show: ({ quality: { judged, wrong } }) =>
        judged ? (
          <>
            {share(judged - wrong, judged)}{' '}
            <span className="small muted">
              <bdi>
                {count(judged - wrong)}/{count(judged)}
              </bdi>
            </span>
          </>
        ) : (
          none
        ),
    },
    {
      label: 'repGoodRatings',
      measure: 'answered',
      rank: ({ satisfaction }) => shareOf(satisfaction.positive, satisfaction.answered),
      show: ({ satisfaction: { positive, answered } }) =>
        answered ? (
          <>
            {share(positive, answered)}{' '}
            <span className="small muted">
              <bdi>
                {count(positive)}/{count(answered)}
              </bdi>
            </span>
          </>
        ) : (
          none
        ),
    },
  ];
  const { rank } = columns[by];
  // Work nobody is credited with stays at the end, because it is not a person to compare.
  const rows = [...report.staff].sort((left, right) => {
    if (!left.staffId || !right.staffId) return left.staffId ? -1 : 1;
    const [a, b] = [rank(left), rank(right)];
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return up ? a - b : b - a;
  });
  const most = Math.max(0, ...report.staff.map((row) => rank(row) ?? 0));
  const everyone: Totals = {
    ...report.firstReply,
    ...report.conversion,
    unanswered: report.pending.unanswered,
    orders: report.staff.reduce((sum, { orders }) => sum + orders, 0),
    refundedOrders: report.staff.reduce((sum, { refundedOrders }) => sum + refundedOrders, 0),
    repeatOrders: report.kinds.repeat,
    receipts: report.combined,
    quality: report.quality,
    satisfaction: report.satisfaction,
  };
  return (
    <NumberTable role="group" aria-label={t.repTeamResults}>
      {/* On a phone the heads leave with their buttons, so one choice takes their place. */}
      <div className="sort-choice phone-only">
        <label>
          <span>{t.repSort}</span>
          <select value={by} onChange={(event) => setOrder({ by: Number(event.target.value), up: false })}>
            {groups.map(({ label, columns: many }, place) => {
              const start = groups.slice(0, place).reduce((sum, { columns: before }) => sum + before, 0);
              return (
                <optgroup key={label} label={t[label]}>
                  {columns.slice(start, start + many).map((column, index) => (
                    <option key={column.label} value={start + index}>
                      {t[column.label]}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </label>
        <button
          type="button"
          className="quiet"
          aria-label={t.repSortTurn}
          title={t.repSortTurn}
          onClick={() => setOrder({ by, up: !up })}
        >
          <Icon name={up ? 'up' : 'down'} size={20} />
        </button>
      </div>
      <table className="numbers is-pinned is-dense">
        <thead>
          <tr className="column-groups">
            <td />
            {groups.map(({ label, columns: many }) => (
              <th scope="colgroup" colSpan={many} key={label}>
                {t[label]}
              </th>
            ))}
          </tr>
          <tr>
            <th scope="col">{t.repPerson}</th>
            {columns.map(({ label }, index) => (
              <th
                scope="col"
                key={label}
                aria-sort={by === index ? (up ? 'ascending' : 'descending') : undefined}
              >
                <button
                  className="text sort"
                  aria-label={fill(t.repSortBy, { column: t[label] })}
                  onClick={() => setOrder({ by: index, up: by === index ? !up : false })}
                >
                  {t[label]}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <m.tr
              key={row.staffId ?? 'none'}
              layout={rows.length <= moving ? 'position' : false}
              transition={{ duration: 0.22 }}
            >
              <th scope="row">
                <span className="person">
                  {row.staffName && <Face name={row.staffName} />}
                  <bdi>{row.staffName ?? t.repNobody}</bdi>
                </span>
              </th>
              {columns.map(({ label, measure, show, rank: value }, index) => (
                <td key={label} className={by === index ? 'is-sorted' : undefined}>
                  {value(row) ? (
                    <Link href={records(measure, { staff: row.staffId ?? 'none' })} prefetch={false}>
                      {show(row)}
                    </Link>
                  ) : (
                    <span>{show(row)}</span>
                  )}
                  {by === index && row.staffId && most > 0 && <ShareBar share={(value(row) ?? 0) / most} />}
                </td>
              ))}
            </m.tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t.repEveryone}</th>
            {columns.map(({ label, measure, show, rank: value }) => (
              <td key={label}>
                {value(everyone) ? (
                  <Link href={records(measure)} prefetch={false}>
                    {show(everyone)}
                  </Link>
                ) : (
                  <span>{show(everyone)}</span>
                )}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </NumberTable>
  );
}
