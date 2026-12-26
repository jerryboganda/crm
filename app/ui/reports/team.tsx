'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { Overview, StaffRow } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { en } from '../../language';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import {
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
          <div className="stack tight">
            <p>{t.repHowCredit}</p>
            <p className="hint">{t.repAsideHelp}</p>
          </div>
          {value.staff.length ? (
            <Results report={value} narrow={narrow} />
          ) : (
            <p className="muted">{t.repNoTeamWork}</p>
          )}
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
      {/* Each button says this itself. On a phone their row stands apart from the figures, so it needs a title. */}
      <p className="small muted phone-only" aria-hidden="true">
        {t.repSort}
      </p>
      <table className="numbers is-pinned">
        <thead>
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
            <tr key={row.staffId ?? 'none'}>
              <th scope="row">
                <bdi>{row.staffName ?? t.repNobody}</bdi>
              </th>
              {columns.map(({ label, measure, show, rank: value }) => (
                <td key={label}>
                  {value(row) ? (
                    <Link href={records(measure, { staff: row.staffId ?? 'none' })} prefetch={false}>
                      {show(row)}
                    </Link>
                  ) : (
                    show(row)
                  )}
                </td>
              ))}
            </tr>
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
                  show(everyone)
                )}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </NumberTable>
  );
}
