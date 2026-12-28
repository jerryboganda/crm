'use client';

import Link from 'next/link';
import type { Age } from '../../../src/reports/facts';
import type { StalledReport as Report } from '../../../src/reports/stalled';
import { ageLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { zoneName } from '../clock';
import { Empty } from '../empty';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { useStages } from '../use-stages';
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

const ages = Object.keys(ageLabels) as Age[];

export function StalledReport() {
  const narrow = useReportQuery();
  return (
    <ReportPage narrow={narrow}>
      <Stalled narrow={narrow} />
    </ReportPage>
  );
}

function Stalled({ narrow }: { narrow: ReportQuery }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  // These deals stand now, so the days chosen for the other reports say nothing here.
  const query = new URLSearchParams(narrow.query);
  for (const name of ['from', 'through', 'grain']) query.delete(name);
  const { value, current, failed, look } = useReport<Report>(`/api/reports/stalled?${query}`);
  return (
    <>
      <ReportStatus report={value} failed={failed} retry={look} />
      {value && (
        <div className="stack report" aria-busy={!current}>
          <Block title={t.repStalledTitle} note={t.repStalledHelp}>
            {value.rows.length ? (
              <Standing report={value} query={query} />
            ) : (
              <Empty icon="target" title={t.repNoOpenDeals} />
            )}
            <p className="small muted as-of">
              <Icon name="clock" size={16} />
              {fill(t.repAsOf, { time: date(value.generatedAt), zone: zoneName(value.timeZone, locale) })}
            </p>
          </Block>
        </div>
      )}
    </>
  );
}

function Standing({ report: { rows }, query }: { report: Report; query: URLSearchParams }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const records = useRecordsLink({ query });
  const { all, nameOf } = useStages();
  const places = all.map(({ id }) => id);
  const stages = [...new Map(rows.map(({ stageId, stage }) => [stageId, stage]))]
    .map(([id, kind]) => ({ id, name: nameOf(id, kind) }))
    .sort((a, b) => places.indexOf(a.id) - places.indexOf(b.id));
  const sum = (field: 'deals' | 'idle', stage?: string, age?: Age) =>
    rows
      .filter((row) => (!stage || row.stageId === stage) && (!age || row.age === age))
      .reduce((total, row) => total + row[field], 0);
  const cell = (field: 'deals' | 'idle', stage?: string, age?: Age) => {
    const total = sum(field, stage, age);
    const narrower = { ...(stage && { stage }), ...(age && { age }) };
    return total ? (
      <Link href={records(field === 'idle' ? 'idle' : 'standing', narrower)} prefetch={false}>
        {count(total)}
      </Link>
    ) : (
      count(0)
    );
  };
  const most = Math.max(...rows.map(({ deals }) => deals));
  const idle = sum('idle');
  const line = (stage?: string) => (
    <>
      {ages.map((age) => (
        <td key={age} style={stage ? shade(sum('deals', stage, age), most) : undefined}>
          {cell('deals', stage, age)}
        </td>
      ))}
      <td className="is-apart">{cell('deals', stage)}</td>
      <td className={`is-apart ${sum('idle', stage) ? 'is-idle' : ''}`}>{cell('idle', stage)}</td>
    </>
  );
  return (
    <>
      {idle > 0 && (
        <Link className="idle-now" href={records('idle')} prefetch={false}>
          <Icon name="alert" size={20} />
          {fill(t.repIdleNow, { count: count(idle) })}
        </Link>
      )}
      <NumberTable role="group" aria-label={t.repStalledTitle}>
        <table className="numbers is-pinned is-spaced is-shaded">
          <thead>
            <tr>
              <th scope="col">{t.repByStage}</th>
              {ages.map((age) => (
                <th scope="col" key={age}>
                  {t[ageLabels[age]]}
                </th>
              ))}
              <th scope="col">{t.repAllAges}</th>
              <th scope="col">{t.repIdle}</th>
            </tr>
          </thead>
          <tbody>
            {stages.map(({ id, name }) => (
              <tr key={id}>
                <th scope="row">
                  <bdi>{name}</bdi>
                </th>
                {line(id)}
              </tr>
            ))}
          </tbody>
          {stages.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">{t.repAllAges}</th>
                {line()}
              </tr>
            </tfoot>
          )}
        </table>
      </NumberTable>
    </>
  );
}
