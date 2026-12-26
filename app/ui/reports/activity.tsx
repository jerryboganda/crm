'use client';

import Link from 'next/link';
import { useState, type PointerEvent } from 'react';
import type { Overview } from '../../../src/reports/overview';
import type { Measure } from '../../../src/reports/records';
import type { en } from '../../language';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { useDays, type useRecordsLink } from './frame';

type Bucket = Overview['buckets'][number];
type Series = Exclude<keyof Bucket, 'date'>;
const series: [Series, keyof typeof en, Measure][] = [
  ['enquiries', 'newEnquiries', 'enquiries'],
  ['opportunities', 'repOpportunities', 'opportunities'],
  ['settledOrders', 'repPaidOrders', 'orders'],
  ['followupsDue', 'repFollowups', 'followups'],
];
const lastDay = (date: string, weekly: boolean, end: string) => {
  if (!weekly) return date;
  const sunday = new Date(Date.parse(date) + 6 * 86_400_000).toISOString().slice(0, 10);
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
  const { buckets, grain } = report;
  const weekly = grain === 'week';
  const label = t[series.find(([name]) => name === shown)![1]];
  const top = buckets.reduce((best, bucket) => (bucket[shown] > best[shown] ? bucket : best), buckets[0]);
  const total = buckets.reduce((sum, bucket) => sum + bucket[shown], 0);
  const point = near === undefined ? undefined : buckets[near];
  const when = (bucket: Bucket) => (weekly ? `${t.repWeek} ${day(bucket.date)}` : day(bucket.date));

  function find({ currentTarget, clientX }: PointerEvent<HTMLDivElement>) {
    const { left, width } = currentTarget.getBoundingClientRect();
    const share = Math.min(0.999, Math.max(0, (clientX - left) / width));
    const forward = getComputedStyle(currentTarget).direction === 'rtl' ? 0.999 - share : share;
    setNear(Math.floor(forward * buckets.length));
  }

  return (
    <section className="section">
      <h2>{t.repActivity}</h2>
      <div className="narrow">
        <label className="short">
          {t.repShow}
          <select value={shown} onChange={(event) => setShown(event.target.value as Series)}>
            {series.map(([name, text]) => (
              <option key={name} value={name}>
                {t[text]}
              </option>
            ))}
          </select>
        </label>
        <p className="reading" aria-hidden="true">
          <strong>{count(point ? point[shown] : total)}</strong>{' '}
          <span className="muted">
            {point ? when(point) : fill(t.repSpan, { from: day(report.from), through: day(report.through) })}
          </span>
        </p>
      </div>
      <figure className="chart">
        <div
          className="plot"
          role="img"
          aria-label={fill(weekly ? t.repPlotWeek : t.repPlot, {
            name: label,
            total: count(total),
            most: count(top[shown]),
            date: day(top.date),
          })}
          onPointerMove={find}
          onPointerDown={find}
          onPointerLeave={() => setNear(undefined)}
        >
          {buckets.map((bucket, index) => (
            <span
              key={bucket.date}
              className={near === index ? 'is-near' : undefined}
              style={{ '--share': top[shown] ? bucket[shown] / top[shown] : 0 } as React.CSSProperties}
            />
          ))}
        </div>
        <figcaption className="plot-days" aria-hidden="true">
          <span>{day(buckets[0].date)}</span>
          {buckets.length > 1 && <span>{day(buckets.at(-1)!.date)}</span>}
        </figcaption>
      </figure>
      <details>
        <summary>{t.repAsTable}</summary>
        <NumberTable role="group" aria-label={t.repActivity}>
          <table className="numbers">
            <thead>
              <tr>
                <th scope="col">{weekly ? t.repWeek : t.repDay}</th>
                {series.map(([name, text]) => (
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
                  {series.map(([name, , measure]) => (
                    <td key={name}>
                      {bucket[name] ? (
                        <Link
                          href={records(measure, {
                            // The first week can start before the period does.
                            from: bucket.date < report.from ? report.from : bucket.date,
                            through: lastDay(bucket.date, weekly, report.through),
                          })}
                          prefetch={false}
                        >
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
      </details>
    </section>
  );
}
