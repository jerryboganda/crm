'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Journey } from '../../../src/reports/filters';
import type { LossReport as Report, LossRow } from '../../../src/reports/losses';
import { journeyLabels, lossReasons, lossSplits, lostItems } from '../../../src/reports/words';
import { Empty } from '../empty';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { Rolling } from '../rolling';
import { useFormats, useWorkspace } from '../session';
import { useStages } from '../use-stages';
import { Segmented, ShareBar } from '../toolbar';
import {
  Block,
  ReportPage,
  ReportStatus,
  useRecordsLink,
  useReport,
  shade,
  useReportQuery,
  type ReportQuery,
} from './frame';

const sum = (rows: LossRow[], field: 'lost' | 'reopened' | 'recovered') =>
  rows.reduce((total, row) => total + row[field], 0);
const known = Object.keys(lossReasons);

export function LossReport() {
  const narrow = useReportQuery();
  return (
    <ReportPage narrow={narrow}>
      <Losses narrow={narrow} />
    </ReportPage>
  );
}

function Losses({ narrow }: { narrow: ReportQuery }) {
  const t = useText();
  const query = new URLSearchParams(narrow.query);
  if (narrow.chosen.compare) query.set('compare', 'previous');
  const { value, current, failed, look } = useReport<Report>(
    narrow.valid ? `/api/reports/losses?${query}` : null,
  );
  const asked = value && (value.rows.length > 0 || Object.keys(value.previous?.reasons ?? {}).length > 0);
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && !asked && <Empty icon="target" title={t.repNoLosses} />}
      {value && asked && (
        <div className="stack report" aria-busy={!current}>
          <Reasons report={value} narrow={narrow} />
          {value.rows.length > 0 && <Split rows={value.rows} narrow={narrow} />}
        </div>
      )}
    </>
  );
}

function useReason() {
  const t = useText();
  return (reason: string) => (Object.hasOwn(lossReasons, reason) ? t[lossReasons[reason]] : reason);
}

function Reasons({ report, narrow }: { report: Report; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const reasonName = useReason();
  const { rows, previous } = report;
  const reasons = [...new Set([...rows.map(({ reason }) => reason), ...Object.keys(previous?.reasons ?? {})])]
    .map((reason) => {
      const own = rows.filter((row) => row.reason === reason);
      return {
        reason,
        lost: sum(own, 'lost'),
        reopened: sum(own, 'reopened'),
        recovered: sum(own, 'recovered'),
      };
    })
    .sort((a, b) => b.lost - a.lost || known.indexOf(a.reason) - known.indexOf(b.reason));
  const most = Math.max(...reasons.map(({ lost }) => lost), 1);
  const [reopened, recovered] = [sum(rows, 'reopened'), sum(rows, 'recovered')];
  return (
    <Block title={t.lossReasons}>
      <div className="loss-reasons">
        <div className="stack">
          <div className="figures">
            <div>
              <span className="muted small">{t.repLostTotal}</span>
              {rows.length ? (
                <Link className="figure" href={records('lost')} prefetch={false}>
                  <Rolling value={sum(rows, 'lost')} />
                </Link>
              ) : (
                <span className="figure">
                  <Rolling value={0} />
                </span>
              )}
            </div>
          </div>
          {reopened > 0 && (
            <Link className="line-link" href={records('reopened')} prefetch={false}>
              <Icon name="undo" size={20} />
              {fill(t.repReopened, { count: count(reopened) })}
            </Link>
          )}
          {recovered > 0 && (
            <Link className="line-link" href={records('recovered')} prefetch={false}>
              <Icon name="check" size={20} />
              {fill(t.repRecovered, { count: count(recovered) })}
            </Link>
          )}
          {rows.length > 0 && (
            <Link className="button quiet" href={records('lost')} prefetch={false}>
              <Icon name="eye" size={20} />
              {t.fileAllLost}
            </Link>
          )}
        </div>
        <ul className="reason-bars">
          {reasons.map(({ reason, ...row }) => (
            <li key={reason}>
              <span>{reasonName(reason)}</span>
              {row.lost ? (
                <Link href={records('lost', { reason })} prefetch={false}>
                  {count(row.lost)}
                </Link>
              ) : (
                <span>{count(0)}</span>
              )}
              <span className="small muted">
                {[
                  previous && fill(t.repBefore, { value: count(previous.reasons[reason] ?? 0) }),
                  row.reopened > 0 && fill(t.repReopened, { count: count(row.reopened) }),
                  row.recovered > 0 && fill(t.repRecovered, { count: count(row.recovered) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <ShareBar share={row.lost / most} />
            </li>
          ))}
        </ul>
      </div>
    </Block>
  );
}

const splits = lossSplits;
type By = keyof typeof splits;

function Split({ rows, narrow }: { rows: LossRow[]; narrow: ReportQuery }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const records = useRecordsLink(narrow);
  const reasonName = useReason();
  const [by, setBy] = useState<By>('item');
  const { nameOf } = useStages();
  /** `more` is what the list behind a number is asked for, so it holds exactly the deals that were counted. */
  const groupsOf = (row: LossRow): { name: string; more: Record<string, string> }[] =>
    ({
      item: lostItems(row).map(({ item, product }) => ({ name: product ?? t.repNoItem, more: { item } })),
      campaign: [{ name: row.campaign ?? t.repNoCampaign, more: { came: row.campaignKey ?? 'none' } }],
      source: [
        {
          name: t[journeyLabels[(row.journey ?? 'unknown') as Journey]],
          more: { source: row.journey ?? 'unknown' },
        },
      ],
      person: [{ name: row.staff ?? t.repNobody, more: { staff: row.staffId ?? 'none' } }],
      stage: [
        {
          name: row.stageId ? nameOf(row.stageId, row.stage ?? '') : t.repNoStage,
          more: { stage: row.stageId ?? 'none' },
        },
      ],
    })[by];
  const found = new Map<string, { name: string; more: Record<string, string>; rows: LossRow[] }>();
  for (const row of rows)
    for (const group of groupsOf(row)) {
      const [key] = Object.values(group.more);
      const own = found.get(key);
      if (own) own.rows.push(row);
      else found.set(key, { ...group, rows: [row] });
    }
  const groups = [...found]
    .map(([key, group]) => ({ key, ...group }))
    .sort((a, b) => sum(b.rows, 'lost') - sum(a.rows, 'lost'));
  const lostTo = (reason: string, among = rows) =>
    sum(
      among.filter((row) => row.reason === reason),
      'lost',
    );
  // The columns stand in the order of the bars above.
  const reasons = [...new Set(rows.map(({ reason }) => reason))].sort(
    (a, b) => lostTo(b) - lostTo(a) || known.indexOf(a) - known.indexOf(b),
  );
  const most = Math.max(...groups.flatMap((group) => reasons.map((reason) => lostTo(reason, group.rows))));
  return (
    <Block title={t.repWhereLost}>
      <Segmented
        label={t.repSplitBy}
        value={by}
        options={(Object.keys(splits) as By[]).map((name) => ({ value: name, label: t[splits[name]] }))}
        onChange={setBy}
      />
      <NumberTable role="group" aria-label={t.repSplitBy}>
        <table className="numbers is-pinned is-shaded">
          <thead>
            <tr>
              <th scope="col">{t[splits[by]]}</th>
              <th scope="col">{t.repLostTotal}</th>
              {reasons.map((reason) => (
                <th scope="col" key={reason}>
                  {reasonName(reason)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => {
              const cell = (lost: number, reason?: string) =>
                lost ? (
                  <Link href={records('lost', { ...group.more, ...(reason && { reason }) })} prefetch={false}>
                    {count(lost)}
                  </Link>
                ) : (
                  count(lost)
                );
              return (
                <tr key={group.key}>
                  <th scope="row">
                    <bdi>{group.name}</bdi>
                  </th>
                  <td>{cell(sum(group.rows, 'lost'))}</td>
                  {reasons.map((reason) => (
                    <td key={reason} style={shade(lostTo(reason, group.rows), most)}>
                      {cell(lostTo(reason, group.rows), reason)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </NumberTable>
      {by === 'item' && rows.some(({ also }) => also.length > 0) && (
        <p className="hint">{t.repSeveralItems}</p>
      )}
    </Block>
  );
}
