'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { currencyDigits } from '../../../src/money';
import type { CampaignNames, CampaignReport as Report } from '../../../src/reports/campaigns';
import { journeyLabels } from '../../../src/reports/words';
import { useRecord } from '../data';
import { Empty } from '../empty';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { Segmented, State } from '../toolbar';
import { Ends, FromAds, Platforms } from './attribution';
import { Adverts, CostSources, FigureTable, useTimes } from './costs';
import {
  Block,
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
  /** Counts the presses, so that asking a second time opens the form again after it was closed. */
  const [opening, setOpening] = useState(0);
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          {value.companySpend && <Return report={value} onImport={() => setOpening((times) => times + 1)} />}
          {value.companySpend && <SpendImport onImported={look} opening={opening} />}
          <Table report={value} narrow={narrow} />
          <FromAds report={value} narrow={narrow} onChange={look} />
          <Journeys report={value} narrow={narrow} />
          {value.companySpend && <Joins report={value} onChange={look} />}
          <div className="ends-and-platforms">
            <Ends report={value} narrow={narrow} />
            {value.companySpend && <Platforms report={value} />}
          </div>
        </div>
      )}
    </>
  );
}

function Return({ report, onImport }: { report: Report; onImport: () => void }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const times = useTimes();
  const { ratio, currency, creditedMinor, spendMinor, outsideMinor, spendCompares } = report;
  const whole = 10 ** currencyDigits(currency);
  const incomplete = report.campaigns.some(({ costGap }) => costGap === 'incomplete');
  return (
    <Block label={t.repReturnTimes} className="return">
      <div className="return-parts">
        <div className="stack">
          {ratio === null ? (
            spendCompares && !incomplete ? (
              <Empty
                icon="megaphone"
                title={t.repNoReturn}
                action={
                  <button type="button" className="quiet" onClick={onImport}>
                    <Icon name="plus" size={20} />
                    {t.repAddCosts}
                  </button>
                }
              />
            ) : (
              <p className="noted">
                <Icon name="alert" size={20} />
                {spendCompares ? t.costNoReturn : t.repSpendFiltered}
              </p>
            )
          ) : (
            <>
              <p className="figure">
                <bdi dir="ltr">{times(ratio)}</bdi>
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
        </div>
        <CostSources report={report} />
      </div>
    </Block>
  );
}

const levels = { campaign: 'repCampaign', set: 'costSet', ad: 'costAd' } as const;

function Table({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const family = useFamily();
  const [level, setLevel] = useState<keyof typeof levels>('campaign');
  const { campaigns, companySpend, spendCompares } = report;
  return (
    <Block title={t.repCampaigns} className="section" note={spendCompares ? t.costHelp : undefined}>
      {!companySpend && <p className="muted">{t.repSpendWhole}</p>}
      <Segmented
        label={t.costLevel}
        value={level}
        options={(Object.keys(levels) as (keyof typeof levels)[]).map((name) => ({
          value: name,
          label: t[levels[name]],
        }))}
        onChange={setLevel}
      />
      {level !== 'campaign' ? (
        <Adverts narrow={narrow} level={level} />
      ) : !campaigns.length ? (
        <Empty icon="megaphone" title={t.repNoCampaigns} />
      ) : (
        <FigureTable
          label={t.repCampaigns}
          first={t.repCampaign}
          rows={campaigns.map((row) => ({
            ...row,
            hint: (
              <span className="campaign-from">
                {family(row.family)}
                {row.proof && (
                  <State
                    tone={row.proof === 'confirmed' ? 'good' : 'wait'}
                    icon={row.proof === 'confirmed' ? 'check' : 'help'}
                  >
                    {row.proof === 'confirmed' ? t.repSure : t.repLikely}
                  </State>
                )}
              </span>
            ),
            more: { [row.id ? 'campaign' : 'came']: row.key },
          }))}
          currency={report.currency}
          narrow={narrow}
          spendCompares={spendCompares}
        />
      )}
    </Block>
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
    <Block
      title={t.repLinks}
      icon="link"
      className="section"
      note={likely.length + strays.length > 0 ? t.repLinksHelp : undefined}
    >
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
    </Block>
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
    <Block title={t.repJourneys} className="section">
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
    </Block>
  );
}
