'use client';

import Link from 'next/link';
import { useState, type CSSProperties, type MouseEvent } from 'react';
import type { Overview } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { en } from '../../language';
import { dayPlus } from '../clock';
import { Empty } from '../empty';
import { Fold } from '../fold';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { Segmented } from '../toolbar';
import { Block, useDays, type useRecordsLink } from './frame';

type Label = keyof typeof en;
type Bucket = Overview['buckets'][number];
type Series = Exclude<keyof Bucket, 'date'>;
const series: { name: Series; label: Label; ask: Label; measure: Measure }[] = [
  { name: 'enquiries', label: 'newEnquiries', ask: 'repWhenEnquiries', measure: 'enquiries' },
  { name: 'opportunities', label: 'repOpportunities', ask: 'repWhenOpportunities', measure: 'opportunities' },
  { name: 'settledOrders', label: 'repPaidOrders', ask: 'repWhenOrders', measure: 'orders' },
  { name: 'followupsDue', label: 'repFollowups', ask: 'repWhenFollowups', measure: 'followups' },
];
const lastDay = (date: string, weekly: boolean, end: string) => {
  if (!weekly) return date;
  const sunday = dayPlus(date, 6);
  return sunday > end ? end : sunday;
};

export function Activity({
  report,
  records,
}: {
  report: Overview;
  records: ReturnType<typeof useRecordsLink>;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const day = useDays();
  const [shown, setShown] = useState<Series>('enquiries');
  const [near, setNear] = useState<number>();
  /** The bar somebody pressed. It stays, so the link to its records can be reached. */
  const [held, setHeld] = useState<number>();
  const { locale } = usePreferences();
  const { buckets, grain } = report;
  const weekly = grain === 'week';
  const chosen = series.find(({ name }) => name === shown)!;
  const label = t[chosen.label];
  const top = buckets.reduce((best, bucket) => (bucket[shown] > best[shown] ? bucket : best), buckets[0]);
  const total = buckets.reduce((sum, bucket) => sum + bucket[shown], 0);
  const at = near ?? held;
  const point = at === undefined ? undefined : buckets[at];
  const short = new Intl.DateTimeFormat(locale, {
    ...(buckets.length > 7 ? { month: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric' }),
    timeZone: 'UTC',
  });
  // At most seven names, with the first and the last day always among them.
  const apart = Math.max(1, Math.ceil((buckets.length - 1) / 6));
  const named = (index: number) => {
    const last = buckets.length - 1;
    return index === last || (index % apart === 0 && last - index >= apart);
  };
  const span = (bucket: Bucket) => ({
    // The first week can start before the period does.
    from: bucket.date < report.from ? report.from : bucket.date,
    through: lastDay(bucket.date, weekly, report.through),
  });
  const when = (bucket: Bucket) => (weekly ? `${t.repWeek} ${day(bucket.date)}` : day(bucket.date));

  function find({ currentTarget, clientX }: MouseEvent<HTMLDivElement>) {
    const { left, width } = currentTarget.getBoundingClientRect();
    const share = Math.min(0.999, Math.max(0, (clientX - left) / width));
    const forward = getComputedStyle(currentTarget).direction === 'rtl' ? 0.999 - share : share;
    return Math.floor(forward * buckets.length);
  }

  return (
    <Block title={t[chosen.ask]} className="activity">
      <Segmented
        label={t.repShow}
        value={shown}
        options={series.map(({ name, label: text }) => ({ value: name, label: t[text] }))}
        onChange={(next) => {
          setShown(next);
          setHeld(undefined);
        }}
      />
      <div className="reading-line">
        <p className="reading" aria-hidden="true">
          <strong>{count(point ? point[shown] : total)}</strong>{' '}
          <span className="muted">
            {point ? when(point) : fill(t.repSpan, { from: day(report.from), through: day(report.through) })}
          </span>
        </p>
        {held !== undefined && buckets[held]?.[shown] > 0 ? (
          <Link className="line-link" href={records(chosen.measure, span(buckets[held]))} prefetch={false}>
            {fill(t.repSeeRecords, { count: count(buckets[held][shown]) })}
            <Icon name="arrow" size={18} />
          </Link>
        ) : (
          total > 0 && (
            <p className="small muted not-printed" aria-hidden="true">
              {t.repPressBar}
            </p>
          )
        )}
      </div>
      {total > 0 ? (
        <figure className="chart">
          {/* The highest bar reaches this line, so its number is the scale. */}
          <span className="plot-top" aria-hidden="true">
            {count(top[shown])}
          </span>
          <div
            className="plot"
            role="img"
            aria-label={fill(weekly ? t.repPlotWeek : t.repPlot, {
              name: label,
              total: count(total),
              most: count(top[shown]),
              date: day(top.date),
            })}
            onPointerMove={(event) => setNear(find(event))}
            onPointerLeave={() => setNear(undefined)}
            onClick={(event) => setHeld(find(event))}
          >
            {buckets.map((bucket, index) => (
              <span
                key={bucket.date}
                className={at === index ? 'is-near' : undefined}
                style={
                  { '--share': bucket[shown] / top[shown], '--at': index / buckets.length } as CSSProperties
                }
              />
            ))}
          </div>
          <figcaption className="plot-days" aria-hidden="true">
            {buckets.map((bucket, index) => (
              <span key={bucket.date}>
                {named(index) && <span>{short.format(new Date(`${bucket.date}T00:00:00Z`))}</span>}
              </span>
            ))}
          </figcaption>
        </figure>
      ) : (
        <Empty icon="chart" title={t.repNone} />
      )}
      <Fold label={t.repAsTable} icon="chevron" look="text">
        <NumberTable role="group" aria-label={t.repActivity}>
          <table className="numbers">
            <thead>
              <tr>
                <th scope="col">{weekly ? t.repWeek : t.repDay}</th>
                {series.map(({ name, label: text }) => (
                  <th scope="col" key={name}>
                    {t[text]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {buckets.map((bucket) => (
                <tr key={bucket.date}>
                  <th scope="row">{day(bucket.date)}</th>
                  {series.map(({ name, measure }) => (
                    <td key={name}>
                      {bucket[name] ? (
                        <Link href={records(measure, span(bucket))} prefetch={false}>
                          {count(bucket[name])}
                        </Link>
                      ) : (
                        count(0)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      </Fold>
    </Block>
  );
}
