'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { currencyDigits } from '../../../src/money';
import type { CampaignNames, CampaignReport as Report } from '../../../src/reports/campaigns';
import { journeyLabels } from '../../../src/reports/words';
import { useRecord } from '../data';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { Ends, FromAds, Platforms } from './attribution';
import { Adverts, CostSources, FigureTable, useTimes } from './costs';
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
          {value.companySpend && <CostSources report={value} />}
          <FromAds report={value} narrow={narrow} onChange={look} />
          <Table report={value} narrow={narrow} />
          {value.companySpend && <Joins report={value} onChange={look} />}
          <Journeys report={value} narrow={narrow} />
          <Ends report={value} narrow={narrow} />
          {value.companySpend && <Platforms report={value} />}
          {value.companySpend && <SpendImport onImported={look} />}
        </div>
      )}
    </>
  );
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
        <p>
          {!spendCompares
            ? t.repSpendFiltered
            : report.campaigns.some(({ costGap }) => costGap === 'incomplete')
              ? t.costNoReturn
              : t.repNoReturn}
        </p>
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

const levels = { campaign: 'repCampaign', set: 'costSet', ad: 'costAd' } as const;

function Table({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const family = useFamily();
  const [level, setLevel] = useState<keyof typeof levels>('campaign');
  const { campaigns, companySpend, spendCompares } = report;
  return (
    <section className="section">
      <h2>{t.repCampaigns}</h2>
      {!companySpend && <p className="muted">{t.repSpendWhole}</p>}
      <div className="switch is-fitted" role="group" aria-label={t.costLevel}>
        {(Object.keys(levels) as (keyof typeof levels)[]).map((name) => (
          <button key={name} aria-pressed={level === name} onClick={() => setLevel(name)}>
            {t[levels[name]]}
          </button>
        ))}
      </div>
      {level !== 'campaign' ? (
        <Adverts narrow={narrow} level={level} />
      ) : !campaigns.length ? (
        <p className="muted">{t.repNoCampaigns}</p>
      ) : (
        <FigureTable
          label={t.repCampaigns}
          first={t.repCampaign}
          rows={campaigns.map((row) => ({
            ...row,
            hint: `${family(row.family)}${row.proof ? ` · ${row.proof === 'confirmed' ? t.repSure : t.repLikely}` : ''}`,
            more: { [row.id ? 'campaign' : 'came']: row.key },
          }))}
          currency={report.currency}
          narrow={narrow}
          spendCompares={spendCompares}
        />
      )}
      {spendCompares && <p className="small muted">{t.costHelp}</p>}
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
      <NumberTable role="group" aria-label={t.repJourneys}>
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
      </NumberTable>
    </section>
  );
}
