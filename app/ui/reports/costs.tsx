'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { AdvertLevel, AdvertReport } from '../../../src/reports/adverts';
import type { CampaignReport as Report } from '../../../src/reports/campaigns';
import type { CostState, Figures } from '../../../src/reports/costs';
import type { Measure } from '../../../src/reports/records';
import { costGaps } from '../../../src/reports/words';
import type { en } from '../../language';
import { useSourceName } from '../heard';
import { Empty } from '../empty';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { NumberTable } from '../number-table';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { ShareBar } from '../toolbar';
import { useDays, useFamily, useRecordsLink, useReport, type ReportQuery } from './frame';

type Label = keyof typeof en;
export const adFailures: Record<string, Label> = {
  token: 'adToken',
  permission: 'adPermission',
  gone: 'adGone',
  refused: 'adRefused',
  busy: 'adBusy',
};

/** Money that came in and went out in several currencies stands on lines of its own. */
export function useAmounts() {
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  return (amounts: { currency: string; amount: number }[]) =>
    amounts.map(({ currency, amount }) => (
      <bdi key={currency} className="stacked">
        {money(amount, currency)}
      </bdi>
    ));
}

export function useTimes() {
  const { locale } = usePreferences();
  const format = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return (ratio: number) => `${format.format(ratio)}×`;
}

const missingShown = 4;
/** Who told the app what the ads cost, when, and which days nobody told it about. */
export function CostSources({ report }: { report: Pick<Report, 'costs' | 'running' | 'spendCompares'> }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const day = useDays();
  const platform = useSourceName();
  const owner = active.role === 'owner';
  if (!report.spendCompares) return null;
  const spans = ({ missing }: CostState) => [
    ...missing
      .slice(0, missingShown)
      .map(({ from, through }) =>
        from === through ? day(from) : fill(t.repSpan, { from: day(from), through: day(through) }),
      ),
    ...(missing.length > missingShown
      ? [fill(t.costMoreGaps, { count: count(missing.length - missingShown) })]
      : []),
  ];
  return (
    <section className="cost-sources" aria-label={t.costSources}>
      <h2>{t.costSources}</h2>
      {!report.costs.length && <p className="muted">{t.costNothing}</p>}
      {report.costs.length > 0 && (
        <ul>
          {report.costs.map((state) => (
            <li key={state.family} className="stack tight">
              <h3>
                <bdi>{platform(state.family)}</bdi>
              </h3>
              {state.accounts.map((account) => (
                <p key={account.id} className={`noted small ${account.failure ? 'is-waiting' : ''}`}>
                  <Icon name={account.failure ? 'alert' : account.ended ? 'plug' : 'refresh'} size={18} />
                  <span>
                    <bdi>{account.name}</bdi>
                    {': '}
                    {[
                      account.failure && t[adFailures[account.failure]],
                      account.ended && t.costEnded,
                      account.syncedAt
                        ? fill(t.costRead, { time: date(account.syncedAt) })
                        : !account.failure && !account.ended && t.costReading,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  </span>
                </p>
              ))}
              {state.file && (
                <p className="noted small">
                  <Icon name="file" size={18} />
                  <span>
                    {state.file.by
                      ? fill(t.costFileBy, { time: date(state.file.at), name: state.file.by })
                      : fill(t.costFile, { time: date(state.file.at) })}
                  </span>
                </p>
              )}
              {state.missingDays > 0 ? (
                <div className="noted small is-waiting">
                  <Icon name="calendar" size={18} />
                  <div>
                    <p>{fill(t.costMissing, { count: count(state.missingDays) })}</p>
                    <ul className="method">
                      {spans(state).map((span) => (
                        <li key={span}>{span}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="noted small muted">
                  <Icon name="check" size={18} />
                  <span>{t.costWhole}</span>
                </p>
              )}
              {state.otherZones.length > 0 && (
                <p className="small">{fill(t.costZones, { zones: state.otherZones.join(', ') })}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {report.running && report.costs.length > 0 && <p className="small muted">{t.costToday}</p>}
      {owner && (
        <p>
          <Link className="line-link" href="/settings/ad-accounts">
            <Icon name="plug" size={20} />
            {t.costConnect}
          </Link>
        </p>
      )}
    </section>
  );
}

export type FigureRow = Figures & {
  key: string;
  name: string;
  hint: ReactNode;
  enquiries: number;
  qualified: number;
  converted: number;
  /** What the list behind a figure is asked for. */
  more: Record<string, string>;
};

/** What each campaign, ad set or ad cost, what came of it, and what one of each came to. */
export function FigureTable({
  label,
  first,
  rows,
  currency,
  narrow,
  spendCompares,
}: {
  label: string;
  first: string;
  rows: FigureRow[];
  currency: string;
  narrow: ReportQuery;
  spendCompares: boolean;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const times = useTimes();
  const amounts = useAmounts();
  const counted = (row: FigureRow, measure: Measure, value: number) =>
    value ? (
      <Link href={records(measure, row.more)} prefetch={false}>
        {count(value)}
      </Link>
    ) : (
      count(value)
    );
  const best = Math.max(0, ...rows.map(({ ratio }) => ratio ?? 0));
  const each = (row: FigureRow, value: number | null, none: Label) =>
    value === null ? (
      <span className="muted">{t[row.costGap ? costGaps[row.costGap] : none]}</span>
    ) : (
      <bdi>{money(value, currency)}</bdi>
    );
  return (
    <NumberTable role="group" aria-label={label}>
      <table className="numbers is-pinned is-dense">
        <thead>
          <tr>
            {[
              first,
              ...(spendCompares ? [t.repReturnTimes, t.repCost, t.costPerQualified, t.costPerPayer] : []),
              t.net,
              t.costPayers,
              t.repPaidOrders,
              t.recConverted,
              t.repQualified,
              t.newEnquiries,
            ].map((heading) => (
              <th scope="col" key={heading}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                <bdi>{row.name || t.repUnnamed}</bdi>
                <span className="hint">{row.hint}</span>
              </th>
              {spendCompares && (
                <>
                  <td>
                    {row.ratio === null ? (
                      <span className="muted">{row.gap && t[costGaps[row.gap]]}</span>
                    ) : (
                      <>
                        <strong>
                          <bdi dir="ltr">{times(row.ratio)}</bdi>
                        </strong>
                        {best > 0 && <ShareBar share={row.ratio / best} />}
                      </>
                    )}
                  </td>
                  <td>
                    {row.spend.length ? amounts(row.spend) : <span className="muted">{t.repNone}</span>}
                  </td>
                  <td>{each(row, row.costPerQualified, 'costNoQualified')}</td>
                  <td>{each(row, row.costPerPayer, 'costNoPayer')}</td>
                </>
              )}
              <td>
                <bdi>{money(row.receipts.netMinor, row.receipts.currency)}</bdi>
              </td>
              <td>{counted(row, 'payers', row.payers)}</td>
              <td>{counted(row, 'advertised', row.orders)}</td>
              <td>{counted(row, 'converted', row.converted)}</td>
              <td>{counted(row, 'qualified', row.qualified)}</td>
              <td>{counted(row, 'enquiries', row.enquiries)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </NumberTable>
  );
}

/** The same figures one level down. Only a visit that names the ad can be counted here. */
export function Adverts({ narrow, level }: { narrow: ReportQuery; level: AdvertLevel }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const family = useFamily();
  const amounts = useAmounts();
  const { value, current, failed, look } = useReport<AdvertReport>(
    narrow.valid ? `/api/reports/adverts?${narrow.query}&level=${level}` : null,
  );
  const report = value?.level === level ? value : undefined;
  if (failed) return <LoadFault label={t.repLoadError} onRetry={look} />;
  if (!report) return <ThreadLoader label={t.loading} />;
  const { unplaced, unsplit } = report;
  return (
    <div className="stack" aria-busy={!current}>
      {!report.rows.length ? (
        <Empty icon="megaphone" title={t.costNoUnits} />
      ) : (
        <FigureTable
          label={t[level === 'ad' ? 'costAds' : 'costSets']}
          first={t[level === 'ad' ? 'costAd' : 'costSet']}
          rows={report.rows.map((row) => ({
            ...row,
            key: row.id,
            hint: (
              <>
                {family(row.family)}
                {[row.campaign, row.set].map(
                  (name, index) =>
                    name && (
                      <span key={index}>
                        {' · '}
                        <bdi>{name}</bdi>
                      </span>
                    ),
                )}
              </>
            ),
            more: { unit: row.id },
          }))}
          currency={report.currency}
          narrow={narrow}
          spendCompares={report.spendCompares}
        />
      )}
      {report.more && <p className="small">{fill(t.costMoreUnits, { count: count(report.rows.length) })}</p>}
      {unsplit.length > 0 && (
        <p className="small">
          {t.costUnsplit} {amounts(unsplit)}
        </p>
      )}
      {(unplaced.qualified > 0 || unplaced.payers > 0) && (
        <p className="small">
          {fill(t.costUnplaced, {
            qualified: count(unplaced.qualified),
            payers: count(unplaced.payers),
            net: money(unplaced.netMinor, report.currency),
          })}
        </p>
      )}
    </div>
  );
}
