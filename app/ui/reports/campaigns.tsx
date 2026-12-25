'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { currencyDigits } from '../../../src/money';
import type { CampaignNames, CampaignReport as Report, CampaignRow } from '../../../src/reports/campaigns';
import { journeyLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { useRecord } from '../data';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import {
  ReportPage,
  ReportStatus,
  useFamily,
  useRecordsLink,
  useReport,
  useReportQuery,
  type ReportQuery,
} from './frame';
import { SpendImport } from './spend-import';

const gaps: Record<NonNullable<CampaignRow['gap']>, keyof typeof en> = {
  noSpend: 'repNoSpend',
  zeroSpend: 'repZeroSpend',
  noRate: 'repNoCostRate',
};

export function CampaignReport() {
  const narrow = useReportQuery();
  return (
    <ReportPage narrow={narrow}>
      <Campaigns narrow={narrow} />
    </ReportPage>
  );
}

function Campaigns({ narrow }: { narrow: ReportQuery }) {
  const { value, current, failed, look } = useReport<Report>(
    narrow.valid ? `/api/reports/campaigns?${narrow.query}` : null,
  );
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          {value.companySpend && <Return report={value} />}
          <Table report={value} narrow={narrow} />
          {value.companySpend && <Joins report={value} onChange={look} />}
          <Journeys report={value} narrow={narrow} />
          {value.companySpend && <SpendImport onImported={look} />}
        </div>
      )}
    </>
  );
}

function useTimes() {
  const { locale } = usePreferences();
  const format = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return (ratio: number) => `${format.format(ratio)}×`;
}

function Return({ report }: { report: Report }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const times = useTimes();
  const { ratio, currency, creditedMinor, spendMinor, outsideMinor, spendCompares } = report;
  const whole = 10 ** currencyDigits(currency);
  return (
    <section className="section">
      {ratio === null ? (
        <p>{spendCompares ? t.repNoReturn : t.repSpendFiltered}</p>
      ) : (
        <>
          <p className="figure">
            <bdi>{times(ratio)}</bdi>
          </p>
          <p>
            <strong>
              {fill(t.repReturn, {
                back: money(Math.round(ratio * whole), currency),
                one: money(whole, currency),
              })}
            </strong>
          </p>
          <p className="muted">
            {fill(t.repReturnFrom, {
              credited: money(creditedMinor, currency),
              spent: money(spendMinor, currency),
              outside: money(outsideMinor, currency),
            })}
          </p>
        </>
      )}
      <p className="small muted">{t.repWindow}</p>
      {report.receipts.missing.length > 0 && (
        <p className="small">
          {fill(t.repNoRate, { currencies: report.receipts.missing.join(', ') })}{' '}
          <Link className="line-link" href="/settings/rates">
            {t.ratesTitle}
          </Link>
        </p>
      )}
    </section>
  );
}

function Table({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const family = useFamily();
  const times = useTimes();
  const { campaigns, companySpend, spendCompares } = report;
  /** A campaign that only a link names has no id. Its sales are found by that name. */
  const opens = (
    { id, family, name }: CampaignRow,
    measure: 'enquiries' | 'qualified' | 'converted' | 'advertised',
    value: number,
    shown: string,
  ) =>
    value && (id || measure === 'advertised') ? (
      <Link
        href={records(measure, id ? { campaign: id } : { came: `name:${family}:${name}` })}
        prefetch={false}
      >
        <bdi>{shown}</bdi>
      </Link>
    ) : (
      <bdi>{shown}</bdi>
    );
  return (
    <section className="section">
      <h2>{t.repCampaigns}</h2>
      {!companySpend && <p className="muted">{t.repSpendWhole}</p>}
      {!campaigns.length ? (
        <p className="muted">{t.repNoCampaigns}</p>
      ) : (
        <div className="scroll-x" role="group" aria-label={t.repCampaigns} tabIndex={0}>
          <table className="numbers is-pinned">
            <thead>
              <tr>
                {[
                  t.repCampaign,
                  ...(spendCompares ? [t.repReturnTimes, t.repCost] : []),
                  t.net,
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
              {campaigns.map((row) => (
                <tr key={row.id ?? `${row.family} ${row.name}`}>
                  <th scope="row">
                    <bdi>{row.name || t.repUnnamed}</bdi>
                    <span className="hint">
                      {family(row.family)}
                      {row.proof && ` · ${row.proof === 'confirmed' ? t.repSure : t.repLikely}`}
                    </span>
                  </th>
                  {spendCompares && (
                    <>
                      <td>
                        {row.ratio === null ? (
                          <span className="muted">{row.gap && t[gaps[row.gap]]}</span>
                        ) : (
                          <strong>{opens(row, 'advertised', row.orders, times(row.ratio))}</strong>
                        )}
                      </td>
                      <td>
                        {row.spend.length ? (
                          row.spend.map(({ currency, amount }) => (
                            <bdi key={currency} className="stacked">
                              {money(amount, currency)}
                            </bdi>
                          ))
                        ) : (
                          <span className="muted">{t.repNone}</span>
                        )}
                      </td>
                    </>
                  )}
                  <td>
                    {opens(
                      row,
                      'advertised',
                      row.orders,
                      money(row.receipts.netMinor, row.receipts.currency),
                    )}
                  </td>
                  <td>{opens(row, 'advertised', row.orders, count(row.orders))}</td>
                  <td>{opens(row, 'converted', row.converted, count(row.converted))}</td>
                  <td>{opens(row, 'qualified', row.qualified, count(row.qualified))}</td>
                  <td>{opens(row, 'enquiries', row.enquiries, count(row.enquiries))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Sales whose link names a campaign without proving it, for a person to settle. */
function Joins({ report, onChange }: { report: Report; onChange: () => void }) {
  const t = useText();
  const { busy, run, post, submit } = useWorkspace();
  const { value, retry } = useRecord<CampaignNames>('/api/reports/names');
  const family = useFamily();
  const settle = async (action: 'link' | 'unlink', campaign: string, key: string) => {
    await post('/api/spend', { action, campaign, key });
    retry();
    onChange();
  };
  const likely = report.campaigns.flatMap((row) =>
    row.id && row.proof === 'inferred'
      ? row.keys.filter(({ proof }) => proof === 'name').map(({ key }) => ({ id: row.id!, row, key }))
      : [],
  );
  const matched = report.campaigns.flatMap((row) =>
    row.id
      ? row.keys.filter(({ proof }) => proof === 'person').map(({ key }) => ({ id: row.id!, row, key }))
      : [],
  );
  const strays = report.campaigns
    .filter((row) => !row.id && row.name)
    .map((row) => ({ row, options: value?.campaigns.filter((known) => known.family === row.family) ?? [] }))
    .filter(({ options }) => options.length);
  if (!likely.length && !matched.length && !strays.length) return null;
  const line = (id: string, name: string, note: ReactNode, action: ReactNode) => (
    <li key={id} className="line line-wraps">
      <span className="stack tight">
        <bdi>
          <strong>{name}</strong>
        </bdi>
        <span className="small muted">{note}</span>
      </span>
      {action}
    </li>
  );
  return (
    <section className="section">
      <h2>{t.repLinks}</h2>
      {likely.length + strays.length > 0 && <p className="muted">{t.repLinksHelp}</p>}
      <ul className="lines">
        {likely.map(({ id, row, key }) =>
          line(
            `${id} ${key}`,
            row.name,
            `${family(row.family)} · ${t.repLikely}`,
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.repSameCampaign}: ${row.name}`}
              onClick={() => void run(() => settle('link', id, key))}
            >
              {t.repSameCampaign}
            </button>,
          ),
        )}
        {strays.map(({ row, options }) =>
          line(
            `${row.family} ${row.name}`,
            row.name,
            family(row.family),
            <form
              className="narrow"
              onSubmit={(event) =>
                submit(event, (fields) => settle('link', String(fields.get('campaign')), row.name))
              }
            >
              <label>
                {t.repBelongsTo}
                <select name="campaign" required defaultValue="">
                  <option value="" disabled>
                    {t.repPickCampaign}
                  </option>
                  {options.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <button className="quiet" disabled={busy} aria-label={`${t.repJoin}: ${row.name}`}>
                {t.repJoin}
              </button>
            </form>,
          ),
        )}
        {matched.map(({ id, row, key }) =>
          line(
            `${id} ${key}`,
            row.name,
            fill(t.repYouMatched, { name: key }),
            <button
              className="text"
              disabled={busy}
              aria-label={`${t.repUndoMatch}: ${row.name}`}
              onClick={() => void run(() => settle('unlink', id, key))}
            >
              {t.repUndoMatch}
            </button>,
          ),
        )}
      </ul>
    </section>
  );
}

function Journeys({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const order = Object.keys(journeyLabels);
  const rows = [...report.journeys].sort((a, b) => order.indexOf(a.journey) - order.indexOf(b.journey));
  if (!rows.length) return null;
  return (
    <section className="section">
      <h2>{t.repJourneys}</h2>
      <div className="scroll-x" role="group" aria-label={t.repJourneys} tabIndex={0}>
        <table className="numbers is-pinned">
          <thead>
            <tr>
              {[
                t.repSource,
                t.newEnquiries,
                t.repOpportunities,
                t.repQualified,
                t.recConverted,
                t.repPaidOrders,
                t.net,
              ].map((heading) => (
                <th scope="col" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.journey}>
                <th scope="row">{t[journeyLabels[row.journey]]}</th>
                {(['enquiries', 'opportunities', 'qualified', 'converted', 'orders'] as const).map(
                  (measure) => (
                    <td key={measure}>
                      {row[measure] ? (
                        <Link href={records(measure, { source: row.journey })} prefetch={false}>
                          {count(row[measure])}
                        </Link>
                      ) : (
                        count(0)
                      )}
                    </td>
                  ),
                )}
                <td>
                  {row.orders ? (
                    <Link href={records('orders', { source: row.journey })} prefetch={false}>
                      <bdi>{money(row.receipts.netMinor, row.receipts.currency)}</bdi>
                    </Link>
                  ) : (
                    <bdi>{money(row.receipts.netMinor, row.receipts.currency)}</bdi>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
