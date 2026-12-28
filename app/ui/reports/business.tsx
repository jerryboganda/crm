'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Overview, Quality, Satisfaction } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { WaitBand } from '../../../src/reports/replies';
import { waitLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { Empty } from '../empty';
import { Fold } from '../fold';
import { Icon, type IconName } from '../icons';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { Rolling } from '../rolling';
import { useFormats, useWorkspace } from '../session';
import { ThreadStroke } from '../thread-line';
import { ShareBar, State } from '../toolbar';
import { Activity } from './activity';
import {
  Block,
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
  const t = useText();
  const query = new URLSearchParams(narrow.query);
  if (narrow.chosen.compare) query.set('compare', 'previous');
  const { value, current, failed, look } = useReport<Overview>(
    narrow.valid ? `/api/reports/overview?${query}` : null,
  );
  const records = useRecordsLink(narrow);
  // One sentence says it better than five empty panels. With a filter chosen each panel answers for itself.
  const filtered = ['staff', 'channel', 'campaign', 'branch', 'team', 'offering'].some(
    (name) => narrow.chosen[name as keyof typeof narrow.chosen],
  );
  const quiet =
    !!value &&
    !filtered &&
    !value.receipts.length &&
    !value.quality.judged &&
    !value.satisfaction.asked &&
    !value.firstReply.replies &&
    value.buckets.every(
      (bucket) => !bucket.enquiries && !bucket.opportunities && !bucket.settledOrders && !bucket.followupsDue,
    );
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          <Path report={value} records={records} />
          {quiet ? (
            <div className="beside">
              <Attention report={value} records={records} />
              <Block label={t.repActivity}>
                <Empty
                  icon="chart"
                  title={t.repQuiet}
                  text={t.repQuietHelp}
                  action={
                    narrow.chosen.days !== '90' && (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => narrow.choose({ days: '90', from: '', through: '' })}
                      >
                        <Icon name="calendar" size={20} />
                        {t.rep90}
                      </button>
                    )
                  }
                />
              </Block>
            </div>
          ) : (
            <>
              <div className="beside">
                <Attention report={value} records={records} />
                <Activity report={value} records={records} />
              </div>
              <FirstReply report={value} records={records} />
              <Receipts report={value} records={records} />
              <div className="pair">
                <ReplyQuality quality={value.quality} records={records} />
                <Ratings satisfaction={value.satisfaction} records={records} />
              </div>
            </>
          )}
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
    <section className="panel path" aria-label={t.repPath}>
      <div className="threadline">
        <ThreadStroke reached={Math.max(0, reached / (steps.length - 1))} />
      </div>
      <ol className="path-steps">
        {steps.map(({ label, measure, value, notes, on }, index) => (
          <li
            key={measure}
            className={`${on ? '' : 'muted'} ${index <= reached ? 'is-reached' : ''} ${index < reached ? 'goes-on' : ''}`}
          >
            <Link href={records(measure)} prefetch={false}>
              <span className="small">{label}</span>
              <span className="path-sum">{value}</span>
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
        <dl className="money-counts">
          {(['qualified', 'excluded'] as const).map((measure) => (
            <div key={measure}>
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
  const all: {
    icon: IconName;
    count: number;
    label: string;
    href: string;
    note?: string | false | null;
  }[] = [
    {
      icon: 'chat',
      count: pending.unanswered,
      label: t.repWaiting,
      href: records('waiting'),
      note: pending.oldestUnansweredAt && fill(t.repLongest, { time: since(pending.oldestUnansweredAt) }),
    },
    { icon: 'clock', count: pending.overdueTasks, label: t.repOverdue, href: records('overdue') },
    { icon: 'user', count: pending.unownedTasks, label: t.repNoOwner, href: records('unowned') },
    { icon: 'eye', count: snapshot.reviews, label: t.reviewTitle, href: '/review' },
    { icon: 'star', count: satisfaction.poor, label: t.repPoor, href: records('poor') },
    {
      icon: 'card',
      count: combined.missing.length,
      label: fill(t.repNoRate, { currencies: combined.missing.join(', ') }),
      note: t.repNoRateHelp,
      href: '/settings/rates',
    },
  ];
  const items = all.filter((item) => item.count > 0);
  return (
    <Block title={t.repAttention} className="attention">
      {items.length ? (
        <ul className="lines">
          {items.map((item) => (
            <li key={item.href}>
              <Link className="line" href={item.href} prefetch={false}>
                <Icon name={item.icon} />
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
        <Empty icon="check" title={t.repNoAttention} />
      )}
      <Link className="line-link at-foot" href={records('planned')} prefetch={false}>
        <Icon name="calendar" size={20} />
        {t.repPlanned}
      </Link>
    </Block>
  );
}

function FirstReply({ report: { firstReply }, records }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, wait } = useFormats(active.time_zone);
  const share = useShare();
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
  return (
    <Block title={t.repAskFirst}>
      {!replies || medianSeconds === null || meanSeconds === null ? (
        <Empty icon="chat" title={t.repNoReplies} />
      ) : (
        <div className="pair">
          <div className="stack">
            <div className="stack tight">
              <span className="muted">{t.repWait}</span>
              <Link className="figure" href={records('replies')} prefetch={false}>
                {wait(medianSeconds)}
              </Link>
              <span className="small muted">{t.repWaitHelp}</span>
            </div>
            <dl className="facts is-roomy">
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
                    <span className="hint">
                      {fill(t.repHandoverHelp, { count: count(handover.replies) })}
                    </span>
                  </dd>
                </>
              )}
              <dt>{t.repMean}</dt>
              <dd>{behind(meanSeconds)}</dd>
            </dl>
          </div>
          {/* Each bar is a share of every first reply, so a long bar really is most of them. */}
          <dl className="spread">
            {bins.map(([label, value]) => (
              <div key={label}>
                <dt>{t[waitLabels[label]]}</dt>
                <dd>
                  {value ? (
                    <Link href={records('replies', { waited: label })} prefetch={false}>
                      {count(value)}
                    </Link>
                  ) : (
                    count(0)
                  )}
                  <span className="muted">{share(value, replies)}</span>
                  <ShareBar share={value / replies} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Block>
  );
}

function Receipts({ report: { receipts, combined, kinds }, records }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  if (!receipts.length)
    return (
      <Block title={t.repReceipts}>
        <Empty icon="card" title={t.repNoReceipts} />
      </Block>
    );
  const counts: [keyof typeof en, Measure, number][] = [
    ['renewals', 'renewals', kinds.renewal],
    ['topUps', 'topups', kinds.top_up],
    ['repRepeat', 'repeats', kinds.repeat],
  ];
  return (
    <Block title={t.repReceipts}>
      {receipts.length === 1 && !combined.missing.length ? (
        <Sum row={receipts[0]} records={records} />
      ) : (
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
      )}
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
    </Block>
  );
}

/** Money in one currency is a sum that anyone can follow: paid, less refunded, is what stays. */
function Sum({ row, records }: { row: Overview['receipts'][number]; records: Records }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const { currency, orders, grossMinor, refundsMinor, netMinor } = row;
  const parts = [
    { label: t.repGross, measure: 'orders', minor: Number(grossMinor), sign: '' },
    { label: t.repRefunded, measure: 'refunds', minor: Number(refundsMinor), sign: '−' },
    { label: t.net, measure: 'orders', minor: Number(netMinor), sign: '=' },
  ] as const;
  return (
    <dl className="sum">
      {parts.map(({ label, measure, minor, sign }, index) => (
        <div key={label}>
          <dt>
            {sign && (
              <span className="sum-sign" aria-hidden="true">
                {sign}
              </span>
            )}
            {label}
          </dt>
          <dd>
            {measure === 'refunds' && !minor ? (
              <bdi>{money(0, currency)}</bdi>
            ) : (
              <Link href={records(measure, { currency })} prefetch={false}>
                <bdi>{money(minor, currency)}</bdi>
              </Link>
            )}
          </dd>
          {!index && (
            <dd className="small muted">
              {t.repPaidOrders}:{' '}
              <Link href={records('orders', { currency })} prefetch={false}>
                {count(orders)}
              </Link>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function ReplyQuality({ quality, records }: { quality: Quality; records: Records }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const share = useShare();
  const { judged, wrong, sent, checked } = quality;
  return (
    <Block title={t.repQuality}>
      {judged > 0 && (
        <div className="stack tight">
          <p className="figure-line">
            <Link className="figure" href={records('judged')} prefetch={false}>
              {share(judged - wrong, judged)}
            </Link>
            <span>{t.repQualityHelp}</span>
          </p>
          <ShareBar share={(judged - wrong) / judged} good />
        </div>
      )}
      <p className="small muted">
        {judged > 0
          ? fill(t.repQualityFrom, { judged: count(judged), sent: count(sent), checked: count(checked) })
          : t.repNoQuality}
      </p>
      {judged > 0 && judged < enough && <State icon="info">{t.repSmall}</State>}
      {wrong > 0 && (
        <Link className="line-link at-foot" href={records('wrong')} prefetch={false}>
          {t.recWrong} ({count(wrong)})
        </Link>
      )}
    </Block>
  );
}

function Ratings({ satisfaction, records }: { satisfaction: Satisfaction; records: Records }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const share = useShare();
  const { asked, answered, positive } = satisfaction;
  return (
    <Block title={t.repRatings}>
      {answered > 0 && (
        <div className="stack tight">
          <p className="figure-line">
            <Link className="figure" href={records('answered')} prefetch={false}>
              {share(positive, answered)}
            </Link>
            <span>{t.repRatingsHelp}</span>
          </p>
          <ShareBar share={positive / answered} good />
        </div>
      )}
      <p className="small muted">
        {asked > 0
          ? fill(t.repRatingsFrom, { answered: count(answered), asked: count(asked) })
          : t.repNoRatings}
      </p>
      {answered > 0 && answered < enough && <State icon="info">{t.repSmall}</State>}
    </Block>
  );
}

function Method() {
  const t = useText();
  return (
    <Fold label={t.repHow} icon="chevron" look="text">
      <ul className="method">
        {[t.repHowEnquiry, t.repHowReply, t.repHowPhone, t.repHowConversion, t.repHowCredit, t.repHowNet].map(
          (line) => (
            <li key={line}>{line}</li>
          ),
        )}
      </ul>
    </Fold>
  );
}
