'use client';

import Link from 'next/link';
import { useId } from 'react';
import type { CampaignReport as Report, Proof } from '../../../src/reports/campaigns';
import type { Measure } from '../../../src/reports/records';
import type { en } from '../../language';
import { zoneName } from '../clock';
import { useSourceName } from '../heard';
import { Fold } from '../fold';
import { NumberTable } from '../number-table';
import { fill, usePreferences, useText } from '../preferences';
import { Save } from '../save';
import { useFormats, useWorkspace } from '../session';
import { ShareBar } from '../toolbar';
import { journeyLabels } from '../../../src/reports/words';
import { Block, useRecordsLink, type ReportQuery } from './frame';

type Label = keyof typeof en;
export const proofLabels: Record<Proof, Label> = {
  ad: 'attAd',
  late: 'attLate',
  organic: 'attOrganic',
  other: 'attOther',
  unknown: 'jUnknown',
};
const proofMeasures: Record<Proof, Measure> = {
  ad: 'advertised',
  late: 'late',
  organic: 'organic',
  other: 'otherSource',
  unknown: 'unknownSource',
};

/** Conversations, qualified opportunities and paid orders, each counted apart, and how sure their source is. */
export function FromAds({
  report,
  narrow,
  onChange,
}: {
  report: Report;
  narrow: ReportQuery;
  onChange: () => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, duration } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const line = (label: Label, measure: Measure, value: number, of?: number) => (
    <div key={measure}>
      <dt>{t[label]}</dt>
      <dd>
        {value ? (
          <Link href={records(measure)} prefetch={false}>
            {count(value)}
          </Link>
        ) : (
          count(0)
        )}
        {of !== undefined && <ShareBar share={of ? value / of : 0} good={measure === 'advertised'} />}
      </dd>
    </div>
  );
  const orders = Object.values(report.proof).reduce((total, value) => total + value, 0);
  return (
    <Block
      title={t.attTitle}
      className="section"
      note={fill(t.repWindow, { days: duration(report.windowDays * 1440) })}
    >
      <dl className="ad-figures">
        {line('attStarted', 'started', report.started)}
        {line('attQualified', 'qualifiedByAd', report.qualifiedByAd)}
        {line('repPaidOrders', 'orders', orders)}
      </dl>
      <h3>{t.attProof}</h3>
      <dl className="proof-bars">
        {(Object.keys(proofLabels) as Proof[]).map((proof) =>
          line(proofLabels[proof], proofMeasures[proof], report.proof[proof], orders),
        )}
        {report.reasons.matched > 0 && line('attMatched', 'matched', report.reasons.matched, orders)}
      </dl>
      {active.role === 'owner' && <WindowForm days={report.windowDays} onChange={onChange} />}
    </Block>
  );
}

function WindowForm({ days, onChange }: { days: number; onChange: () => void }) {
  const t = useText();
  const { submit, write } = useWorkspace();
  const help = useId();
  return (
    <Fold label={t.attWindow} icon="clock">
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            await write({ action: 'attribution-window', days: Number(fields.get('days')) });
            onChange();
          })
        }
      >
        <div className="fields">
          <label>
            {t.attDays}
            <input
              key={days}
              name="days"
              type="number"
              required
              min={1}
              max={90}
              defaultValue={days}
              aria-describedby={help}
            />
          </label>
        </div>
        <p id={help} className="hint">
          {t.attDaysHelp}
        </p>
        <div>
          <Save>{t.attSave}</Save>
        </div>
      </form>
    </Fold>
  );
}

/** Both ends of the customer's way here, for the same paid orders. */
export function Ends({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  if (!report.ends.length) return null;
  return (
    <Block title={t.attEnds} className="section" note={t.attEndsHelp}>
      <NumberTable role="group" aria-label={t.attEnds}>
        <table className="numbers is-pinned">
          <thead>
            <tr>
              {[t.repSource, t.attFirst, t.attLast].map((heading) => (
                <th scope="col" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.ends.map((row) => (
              <tr key={row.journey}>
                <th scope="row">{t[journeyLabels[row.journey]]}</th>
                {(['first', 'last'] as const).map((end) => (
                  <td key={end}>
                    {row[end] ? (
                      <Link href={records('orders', { [end]: row.journey })} prefetch={false}>
                        {count(row[end])}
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
    </Block>
  );
}

/** What an advert platform claims for itself, beside the same days here, and in words why the two differ. */
export function Platforms({ report }: { report: Report }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count, money, duration } = useFormats(active.time_zone);
  const platformName = useSourceName();
  const { platforms, reasons, periodDays, timeZone } = report;
  if (!platforms.length)
    return (
      <Block title={t.attPlatforms} className="section">
        <p className="muted">{report.spendCompares ? t.attPlatformsNone : t.repSpendFiltered}</p>
      </Block>
    );
  const missing = [...new Set(platforms.flatMap(({ value }) => value?.missing ?? []))];
  const claimed = (value: string | null) => value ?? <span className="muted">{t.attNotSaid}</span>;
  const because: [Label, number][] = [
    ['attWhyLate', reasons.late],
    ['attWhyUnknown', reasons.unknown],
    ['attWhyMatched', reasons.matched],
    ['attWhyByHand', reasons.byHand],
    ['attWhyRenewals', reasons.renewals],
    ['attWhyRefunds', reasons.refunds],
  ];
  return (
    <Block title={t.attPlatforms} className="section" note={t.attPlatformsHelp}>
      <NumberTable role="group" aria-label={t.attPlatforms}>
        <table className="numbers is-pinned is-dense">
          <thead>
            <tr>
              {[
                t.attPlatform,
                t.attConvTheirs,
                t.attConvOurs,
                t.attBuyTheirs,
                t.attBuyOurs,
                t.attValueTheirs,
                t.attValueOurs,
              ].map((heading) => (
                <th scope="col" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {platforms.map(({ family: name, conversations, purchases, value, ours }) => (
              <tr key={name}>
                <th scope="row">
                  <bdi>{platformName(name)}</bdi>
                </th>
                <td>{claimed(conversations === null ? null : count(conversations))}</td>
                <td>{count(ours.conversations)}</td>
                <td>{claimed(purchases === null ? null : count(purchases))}</td>
                <td>{count(ours.orders)}</td>
                <td>
                  <bdi>{claimed(value && money(value.grossMinor, value.currency))}</bdi>
                </td>
                <td>
                  <bdi>{money(ours.receipts.netMinor, ours.receipts.currency)}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </NumberTable>
      {missing.length > 0 && (
        <p className="small">
          {fill(t.repNoRate, { currencies: missing.join(', ') })}{' '}
          <Link className="line-link" href="/settings/rates">
            {t.ratesTitle}
          </Link>
        </p>
      )}
      <h3>{t.attWhy}</h3>
      <ul className="method">
        <li>{fill(t.attWhyWindow, { days: duration(report.windowDays * 1440) })}</li>
        <li>{fill(t.attWhyDay, { zone: zoneName(timeZone, locale) })}</li>
        {platforms
          .filter(({ days }) => days < periodDays)
          .map(({ family: name, days }) => (
            <li key={name}>
              {fill(t.attWhyDays, {
                platform: platformName(name),
                some: count(days),
                all: count(periodDays),
              })}
            </li>
          ))}
        {because
          .filter(([, value]) => value > 0)
          .map(([label, value]) => (
            <li key={label}>{fill(t[label], { count: count(value) })}</li>
          ))}
      </ul>
    </Block>
  );
}
