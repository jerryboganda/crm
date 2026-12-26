'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Overview, Quality, Satisfaction } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { WaitBand } from '../../../src/reports/replies';
import { waitLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { Rolling } from '../rolling';
import { useFormats, useWorkspace } from '../session';
import { ThreadStroke } from '../thread-line';
import { Activity } from './activity';
import {
  enough,
  ReportPage,
  ReportStatus,
  useRecordsLink,
  useReport,
  useReportQuery,
  useShare,
  type ReportQuery,
} from './frame';

type Records = ReturnType<typeof useRecordsLink>;
type Part = { report: Overview; records: Records };

export function BusinessReport() {
  const narrow = useReportQuery();
  return (
    <ReportPage narrow={narrow}>
      <Business narrow={narrow} />
    </ReportPage>
  );
}

function Business({ narrow }: { narrow: ReportQuery }) {
  const query = new URLSearchParams(narrow.query);
  if (narrow.chosen.compare) query.set('compare', 'previous');
  const { value, current, failed, look } = useReport<Overview>(
    narrow.valid ? `/api/reports/overview?${query}` : null,
  );
  const records = useRecordsLink(narrow);
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          <Path report={value} records={records} />
          <Attention report={value} records={records} />
          <Activity report={value} records={records} />
          <FirstReply report={value} records={records} />
          <Receipts report={value} records={records} />
          <div className="pair">
            <ReplyQuality quality={value.quality} records={records} />
            <Ratings satisfaction={value.satisfaction} records={records} />
          </div>
          <Method />
        </div>
      )}
    </>
  );
}

/** The product's thread again, here for everyone at once: drawn as far as this period's customers came. */
function Path({ report, records }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money, wait } = useFormats(active.time_zone);
  const share = useShare();
  const { enquiries, firstReply, conversion, combined, kinds, previous } = report;
  const orders = kinds.initial + kinds.renewal + kinds.top_up;
  const steps: {
    label: string;
    measure: Measure;
    value: ReactNode;
    on: boolean;
    notes: (string | false)[];
  }[] = [
    {
      label: t.newEnquiries,
      measure: 'enquiries',
      value: <Rolling value={enquiries} />,
      on: enquiries > 0,
      notes: [!!previous && fill(t.repBefore, { value: count(previous.enquiries) })],
    },
    {
      label: t.repAnswered,
      measure: 'replies',
      value: <Rolling value={firstReply.replies} />,
      on: firstReply.replies > 0,
      notes: [
        firstReply.medianSeconds !== null && fill(t.repTypical, { time: wait(firstReply.medianSeconds) }),
        !!previous &&
          previous.medianSeconds !== null &&
          fill(t.repBefore, { value: wait(previous.medianSeconds) }),
      ],
    },
    {
      label: t.repOpportunities,
      measure: 'opportunities',
      value: <Rolling value={conversion.opportunities} />,
      on: conversion.opportunities > 0,
      notes: [
        conversion.qualified > 0 &&
          fill(t.repPaidShare, { share: share(conversion.converted, conversion.qualified) }),
        conversion.provisional > 0 && fill(t.repStillTime, { count: count(conversion.provisional) }),
        !!previous &&
          previous.conversion.qualified > 0 &&
          fill(t.repBefore, {
            value: share(previous.conversion.converted, previous.conversion.qualified),
          }),
      ],
    },
    {
      label: t.net,
      measure: 'orders',
      value: <bdi>{money(combined.netMinor, combined.currency)}</bdi>,
      on: orders > 0,
      notes: [
        fill(t.orderCount, { count: count(orders) }),
        report.receipts.length > 1 && fill(t.repCombined, { currency: combined.currency }),
        !!previous &&
          fill(t.repBefore, { value: money(previous.combined.netMinor, previous.combined.currency) }),
      ],
    },
  ];
  const reached = steps.findLastIndex(({ on }) => on);
  return (
    <section className="money-run" aria-label={t.repPath}>
      <div className="threadline">
        <ThreadStroke reached={reached < 0 ? 0 : Math.max(0.03, reached / (steps.length - 1))} />
      </div>
      <ol className="path-steps">
        {steps.map(({ label, measure, value, notes, on }) => (
          <li key={measure} className={on ? undefined : 'muted'}>
            <Link href={records(measure)} prefetch={false}>
              <span className="small">{label}</span>
              <span className="money-sum">{value}</span>
              {notes.map(
                (note) =>
                  note && (
                    <span key={note} className="small muted">
                      {note}
                    </span>
                  ),
              )}
            </Link>
          </li>
        ))}
      </ol>
      {conversion.opportunities > 0 && (
        <dl className="facts">
          {(['qualified', 'excluded'] as const).map((measure) => (
            <div key={measure} className="contents">
              <dt>{measure === 'qualified' ? t.repQualified : t.repLeftOut}</dt>
              <dd>
                {conversion[measure] ? (
                  <Link href={records(measure)} prefetch={false}>
                    {count(conversion[measure])}
                  </Link>
                ) : (
                  count(0)
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Attention({ report, records }: Part) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count, since } = useFormats(active.time_zone);
  const { pending, satisfaction, combined } = report;
  const items = [
    {
      count: pending.unanswered,
      label: t.repWaiting,
      href: records('waiting'),
      note: pending.oldestUnansweredAt && fill(t.repLongest, { time: since(pending.oldestUnansweredAt) }),
    },
    { count: pending.overdueTasks, label: t.repOverdue, href: records('overdue') },
    { count: pending.unownedTasks, label: t.repNoOwner, href: records('unowned') },
    { count: snapshot.reviews, label: t.reviewTitle, href: '/review' },
    { count: satisfaction.poor, label: t.repPoor, href: records('poor') },
    {
      count: combined.missing.length,
      label: fill(t.repNoRate, { currencies: combined.missing.join(', ') }),
      note: t.repNoRateHelp,
      href: '/settings/rates',
    },
  ].filter((item) => item.count > 0);
  return (
    <section className="section">
      <h2>{t.repAttention}</h2>
      {items.length ? (
        <ul className="lines">
          {items.map((item) => (
            <li key={item.href}>
              <Link className="line" href={item.href} prefetch={false}>
                <span className="stack tight">
                  <strong>{item.label}</strong>
                  {item.note && <span className="small muted">{item.note}</span>}
                </span>
                <span className="queue-count">{count(item.count)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t.repNoAttention}</p>
      )}
      <p>
        <Link className="line-link" href={records('planned')} prefetch={false}>
          {t.repPlanned}
        </Link>
      </p>
    </section>
  );
}

function FirstReply({ report: { firstReply }, records }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, wait } = useFormats(active.time_zone);
  const { replies, medianSeconds, meanSeconds, wholeMedianSeconds, handover } = firstReply;
  const bins: [WaitBand, number][] = [
    ['under5', firstReply.under5Minutes],
    ['under15', firstReply.under15Minutes],
    ['under60', firstReply.under60Minutes],
    ['over60', firstReply.atLeast60Minutes],
  ];
  /** A typical and a mean wait are made of every first reply, so that is what they open. */
  const behind = (seconds: number) => (
    <Link href={records('replies')} prefetch={false}>
      {wait(seconds)}
    </Link>
  );
  const most = Math.max(...bins.map(([, value]) => value));
  return (
    <section className="section">
      <h2>{t.repFirstReply}</h2>
      {!replies || medianSeconds === null || meanSeconds === null ? (
        <p className="muted">{t.repNoReplies}</p>
      ) : (
        <div className="pair">
          <dl className="facts is-roomy">
            <dt>{t.repWait}</dt>
            <dd>
              <strong>{behind(medianSeconds)}</strong>
              <span className="hint">{t.repWaitHelp}</span>
            </dd>
            {wholeMedianSeconds !== null && (
              <>
                <dt>{t.repWholeWait}</dt>
                <dd>
                  {behind(wholeMedianSeconds)}
                  <span className="hint">{t.repWholeWaitHelp}</span>
                </dd>
              </>
            )}
            {handover.medianSeconds !== null && (
              <>
                <dt>{t.repHandover}</dt>
                <dd>
                  <Link href={records('handovers')} prefetch={false}>
                    {wait(handover.medianSeconds)}
                  </Link>
                  <span className="hint">{fill(t.repHandoverHelp, { count: count(handover.replies) })}</span>
                </dd>
              </>
            )}
            <dt>{t.repMean}</dt>
            <dd>{behind(meanSeconds)}</dd>
          </dl>
          <dl className="spread">
            {bins.map(([label, value]) => (
              <div key={label} style={{ '--share': most ? value / most : 0 } as React.CSSProperties}>
                <dt>{t[waitLabels[label]]}</dt>
                <dd>
                  {value ? (
                    <Link href={records('replies', { waited: label })} prefetch={false}>
                      {count(value)}
                    </Link>
                  ) : (
                    count(0)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}

function Receipts({ report: { receipts, combined, kinds }, records }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  if (!receipts.length)
    return (
      <section className="section">
        <h2>{t.repReceipts}</h2>
        <p className="muted">{t.repNoReceipts}</p>
      </section>
    );
  const counts: [keyof typeof en, Measure, number][] = [
    ['renewals', 'renewals', kinds.renewal],
    ['topUps', 'topups', kinds.top_up],
    ['repRepeat', 'repeats', kinds.repeat],
  ];
  return (
    <section className="section">
      <h2>{t.repReceipts}</h2>
      <NumberTable role="group" aria-label={t.repReceipts}>
        <table className="numbers">
          <thead>
            <tr>
              {[t.repCurrency, t.repPaidOrders, t.repGross, t.repRefunded, t.net].map((heading) => (
                <th scope="col" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {receipts.map(({ currency, orders, grossMinor, refundsMinor, netMinor }) => (
              <tr key={currency}>
                <th scope="row">
                  <bdi>{currency}</bdi>
                </th>
                <td>
                  <Link href={records('orders', { currency })} prefetch={false}>
                    {count(orders)}
                  </Link>
                </td>
                {(
                  [
                    ['orders', grossMinor],
                    ['refunds', refundsMinor],
                    ['orders', netMinor],
                  ] as const
                ).map(([measure, minor], index) => (
                  <td key={index}>
                    {measure === 'refunds' && !Number(minor) ? (
                      <bdi>{money(0, currency)}</bdi>
                    ) : (
                      <Link href={records(measure, { currency })} prefetch={false}>
                        <bdi>{money(Number(minor), currency)}</bdi>
                      </Link>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {receipts.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>
                  {fill(t.repCombined, { currency: combined.currency })}
                  {combined.missing.length > 0 && (
                    <span className="hint">
                      {fill(t.repNoRate, { currencies: combined.missing.join(', ') })}
                    </span>
                  )}
                </th>
                {(
                  [
                    ['orders', combined.grossMinor],
                    ['refunds', combined.refundsMinor],
                    ['orders', combined.netMinor],
                  ] as const
                ).map(([measure, minor], index) => (
                  <td key={index}>
                    {/* Without a rate for every currency the sum leaves orders out, and the list would not. */}
                    {combined.missing.length || !minor ? (
                      <bdi>{money(minor, combined.currency)}</bdi>
                    ) : (
                      <Link href={records(measure)} prefetch={false}>
                        <bdi>{money(minor, combined.currency)}</bdi>
                      </Link>
                    )}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </NumberTable>
      {counts.some(([, , value]) => value > 0) && (
        <dl className="money-counts">
          {counts
            .filter(([, , value]) => value > 0)
            .map(([label, measure, value]) => (
              <div key={label}>
                <dt>{t[label]}</dt>
                <dd>
                  <Link href={records(measure)} prefetch={false}>
                    {count(value)}
                  </Link>
                </dd>
              </div>
            ))}
        </dl>
      )}
    </section>
  );
}

function ReplyQuality({ quality, records }: { quality: Quality; records: Records }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const share = useShare();
  const { judged, wrong, sent, checked } = quality;
  return (
    <section className="section">
      <h2>{t.repQuality}</h2>
      {judged > 0 && (
        <p>
          <Link className="figure" href={records('judged')} prefetch={false}>
            {share(judged - wrong, judged)}
          </Link>{' '}
          {t.repQualityHelp}
        </p>
      )}
      <p className="small muted">
        {judged > 0
          ? fill(t.repQualityFrom, { judged: count(judged), sent: count(sent), checked: count(checked) })
          : t.repNoQuality}
        {judged > 0 && judged < enough && ` ${t.repSmall}`}
      </p>
      {wrong > 0 && (
        <p>
          <Link className="line-link" href={records('wrong')} prefetch={false}>
            {t.recWrong} ({count(wrong)})
          </Link>
        </p>
      )}
    </section>
  );
}

function Ratings({ satisfaction, records }: { satisfaction: Satisfaction; records: Records }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const share = useShare();
  const { asked, answered, positive } = satisfaction;
  return (
    <section className="section">
      <h2>{t.repRatings}</h2>
      {answered > 0 && (
        <p>
          <Link className="figure" href={records('answered')} prefetch={false}>
            {share(positive, answered)}
          </Link>{' '}
          {t.repRatingsHelp}
        </p>
      )}
      <p className="small muted">
        {asked > 0
          ? fill(t.repRatingsFrom, { answered: count(answered), asked: count(asked) })
          : t.repNoRatings}
        {answered > 0 && answered < enough && ` ${t.repSmall}`}
      </p>
    </section>
  );
}

function Method() {
  const t = useText();
  return (
    <details>
      <summary>{t.repHow}</summary>
      <ul className="method">
        {[t.repHowEnquiry, t.repHowReply, t.repHowPhone, t.repHowConversion, t.repHowCredit, t.repHowNet].map(
          (line) => (
            <li key={line}>{line}</li>
          ),
        )}
      </ul>
    </details>
  );
}
