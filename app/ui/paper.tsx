'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { PageFile, Value } from '../../src/sheets';
import { ar, en } from '../language';
import { Empty } from './empty';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { usePreferences, useText } from './preferences';
import { formatsFor, joinMoney, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

/** More columns than this need the long side of the paper. */
const upright = 7;

/** A report as a page for paper. It speaks the language it was made in, whatever the reader's screen is set to. */
export function Paper({ id }: { id: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const [page, setPage] = useState<PageFile>();
  const [fault, setFault] = useState<'filePageGone' | 'filePageError' | 'denied'>();
  const [attempt, setAttempt] = useState(0);
  const asked = useRef('');
  useEffect(() => {
    const mine = `${active.id} ${id} ${attempt}`;
    // Each opening is written down, so one visit asks once.
    if (asked.current === mine) return;
    asked.current = mine;
    setFault(undefined);
    fetch(`/api/exports/${id}`, { method: 'POST', headers: { 'x-workspace': active.id } })
      .then(async (response) => {
        // A file for a spreadsheet has no page to show.
        const shows = response.headers.get('content-type')?.startsWith('application/json');
        const answer = response.ok && shows ? ((await response.json()) as PageFile) : undefined;
        if (asked.current !== mine) return;
        if (answer) setPage(answer);
        else
          setFault(
            response.status === 403 ? 'denied' : response.status < 500 ? 'filePageGone' : 'filePageError',
          );
      })
      .catch(() => asked.current === mine && setFault('filePageError'));
  }, [active.id, id, attempt]);

  return (
    <div className="page">
      <div className="paper-bar not-printed">
        <Link className="back-link" href="/downloads">
          <Icon name="back" size={18} />
          {t.filesTitle}
        </Link>
        {page && (
          <button type="button" className="primary" onClick={() => window.print()}>
            <Icon name="print" size={20} />
            {t.filePrint}
          </button>
        )}
      </div>
      {!page && !fault && <ThreadLoader label={t.loading} />}
      {fault === 'filePageError' ? (
        <LoadFault label={t[fault]} onRetry={() => setAttempt(attempt + 1)} />
      ) : (
        fault && (
          <div role="alert">
            <Empty icon={fault === 'denied' ? 'lock' : 'alert'} title={t[fault]} />
          </div>
        )
      )}
      {page && <Sheets page={page} />}
    </div>
  );
}

const counts = (value: Value) => typeof value === 'number' || (typeof value === 'object' && !words(value));
const words = (value: Value) =>
  value === null || typeof value === 'string' || (typeof value === 'object' && 'word' in value);

function Sheets({ page: { business, title, locale, zone, about, sheets } }: { page: PageFile }) {
  const t = locale === 'ar' ? ar : en;
  const { look } = usePreferences();
  const service = look.names[locale];
  const formats = formatsFor(locale, zone);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const show = (value: Value) => {
    if (value === null || typeof value === 'string') return value;
    if (typeof value === 'number') return formats.count(value);
    if ('money' in value) return formats.money(value.money, value.currency);
    if ('micros' in value)
      return joinMoney(
        new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: value.currency,
          maximumFractionDigits: 6,
        }).formatToParts(value.micros / 1_000_000),
        locale,
      );
    if ('at' in value) return formats.date(value.at);
    if ('day' in value) return day.format(new Date(`${value.day}T00:00:00Z`));
    if ('seconds' in value)
      return value.exact ? formats.left(Math.round(value.seconds / 60)) : formats.wait(value.seconds);
    if ('share' in value) return share.format(Math.floor((value.share[0] * 1000) / value.share[1]) / 1000);
    return value.word;
  };
  const line = (cells: Value[], key: number) => (
    <tr key={key}>
      {cells.map((value, place) => (
        <td key={place} className={counts(value) ? 'counted' : undefined}>
          {value !== null && <bdi>{show(value)}</bdi>}
        </td>
      ))}
    </tr>
  );
  const wide = sheets.some(({ columns }) => columns.length > upright);
  return (
    <article
      className={`panel paper ${wide ? 'is-wide' : ''}`}
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      aria-labelledby="paper-title"
    >
      <header>
        {business.logo && <img src={`/api/logos/${business.id}/${business.logo}`} alt="" height={48} />}
        <div>
          <p>
            <bdi>{business.name}</bdi>
          </p>
          <h1 id="paper-title">{title}</h1>
        </div>
        <p className="paper-service small muted">
          {look.logo ? (
            <img src={`/api/look/${look.logo}`} alt={service} height={32} />
          ) : (
            <bdi>{service}</bdi>
          )}
        </p>
      </header>
      <dl className="facts">
        {about.map(([label, value], index) => (
          <div key={index} className="contents">
            <dt>{label}</dt>
            <dd>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {sheets.map((sheet, index) => (
        <section key={index} aria-label={sheet.title}>
          {sheets.length > 1 && <h2>{sheet.title}</h2>}
          {sheet.rows.length ? (
            <NumberTable role="group" aria-label={sheet.title}>
              <table>
                <thead>
                  <tr>
                    {sheet.columns.map(({ key, label }, place) => (
                      <th
                        key={key}
                        scope="col"
                        className={sheet.rows.some((row) => counts(row[place])) ? 'counted' : undefined}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>{sheet.rows.map(line)}</tbody>
                {/* Not a foot, which a browser would print again under every page. */}
                {!!sheet.totals?.length && <tbody className="sums">{sheet.totals.map(line)}</tbody>}
              </table>
            </NumberTable>
          ) : (
            <p>{t.fileNoRows}</p>
          )}
          {sheet.more && <p className="small not-printed">{t.filePageMore}</p>}
        </section>
      ))}
    </article>
  );
}
