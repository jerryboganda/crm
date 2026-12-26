'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Figure, PersonSummary, ResultRow, TeamResults } from '../../../src/reports/results';
import { figureLabels } from '../../../src/reports/words';
import { Export } from '../export';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { useAttendanceFormats } from '../shift';
import { ReportStatus, useReport, useShare } from './frame';
import { type Chosen, listLink, Opens, PeriodChoice, ResultPage, useResultPeriod } from './result-period';

/** Leaders get the table of their people. Everyone else gets their own work. */
export function ResultReport() {
  const { active } = useWorkspace();
  const leads = active.role === 'owner' || active.role === 'manager';
  return <ResultPage actions={<SavedLink />}>{leads ? <Team /> : <Person />}</ResultPage>;
}

export function PersonResults({ person }: { person: string }) {
  const t = useText();
  const { chosen } = useResultPeriod();
  const kept = new URLSearchParams(Object.entries(chosen).filter(([, value]) => value));
  return (
    <ResultPage
      title={t.resPerson}
      actions={
        <Link className="line-link" href={`/overview/results${kept.size ? `?${kept}` : ''}`}>
          {t.recBack}
        </Link>
      }
    >
      <Person person={person} />
    </ResultPage>
  );
}

function SavedLink() {
  const t = useText();
  return (
    <Link className="line-link" href="/overview/results/saved">
      {t.resSaved}
    </Link>
  );
}

function Team() {
  const t = useText();
  const asked = useResultPeriod();
  const { query, valid } = asked;
  const { value, current, failed, look } = useReport<TeamResults>(
    valid ? `/api/reports/results?${query}` : null,
  );
  return (
    <>
      <PeriodChoice asked={asked} />
      {valid && <Export kind="results" query={query} />}
      {valid && <ReportStatus report={value} failed={failed} retry={look} />}
      {valid && value && (
        <div className="stack report" aria-busy={!current}>
          <Table report={value} asked={asked} />
          <Method />
        </div>
      )}
    </>
  );
}

/** Why no target stands beside the deals, when one may well be set. */
function NoTarget({ report: { period, channel } }: { report: Pick<TeamResults, 'period' | 'channel'> }) {
  const t = useText();
  const why = channel ? t.resNoTargetChannel : period === 'own' ? t.resNoTargetOwn : undefined;
  return why ? <p className="hint">{why}</p> : null;
}

function Table({ report, asked }: { report: TeamResults; asked: Chosen }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { length, span, time } = useAttendanceFormats();
  const share = useShare();
  const { rows, total, summed, period, shifts, from } = report;
  if (period === 'shift' && !rows.length)
    return <p className="muted">{shifts ? t.resNoShift : t.resShiftsOff}</p>;
  const columns: { figure?: Figure; label: string; show: (row: ResultRow) => ReactNode }[] = [
    ...(['waits', 'inTime', 'late', 'unanswered'] as const).map((figure) => ({
      figure,
      label: t[figureLabels[figure]],
      show: (row: ResultRow) => count(row[figure]),
    })),
    {
      figure: 'waits',
      label: t.resShare,
      show: (row) => (row.share === null ? <Without>{t.repNone}</Without> : share(row.share, 1000)),
    },
    { figure: 'deals', label: t.targetDeals, show: (row) => count(row.deals) },
    {
      label: t.targetValue,
      show: (row) =>
        row.target === null
          ? row.kind !== 'nobody' && <Without>{t.targetNotSet}</Without>
          : count(row.target),
    },
    {
      figure: 'deals',
      label: t.targetReached,
      show: (row) => row.reached !== null && share(row.reached, 1000),
    },
    ...(shifts
      ? [{ label: t.shiftNet, show: (row: ResultRow) => row.worked !== null && length(row.worked) }]
      : []),
  ];
  const cells = (row: ResultRow) =>
    columns.map(({ figure, label, show }) => {
      const shown = show(row);
      return (
        <td key={label}>
          {figure && shown ? (
            <Opens
              on={row[figure as 'waits'] > 0}
              to={listLink(asked.query, figure, row.kind === 'everyone' ? {} : { person: row.id ?? 'none' })}
            >
              {shown}
            </Opens>
          ) : (
            shown
          )}
        </td>
      );
    });
  return (
    <section className="section" aria-label={t.resTitle}>
      <NoTarget report={report} />
      <NumberTable role="group" aria-label={t.resTitle}>
        <table className="numbers is-pinned">
          <thead>
            <tr>
              <th scope="col">{t.repPerson}</th>
              {columns.map(({ label }) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id ?? 'none'}>
                <th scope="row">
                  {row.id ? (
                    <Link
                      href={`/overview/results/${encodeURIComponent(row.id)}?${asked.query}`}
                      prefetch={false}
                    >
                      <bdi>{row.left ? fill(t.repPersonLeft, { name: row.name! }) : row.name}</bdi>
                    </Link>
                  ) : (
                    t.repNobody
                  )}
                  {row.spans.map((shift) => (
                    <span className="hint" key={shift.from}>
                      {shift.until
                        ? span(shift.from, shift.until, from)
                        : fill(t.shiftRunning, { time: time(shift.from, from) })}
                    </span>
                  ))}
                </th>
                {cells(row)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t.repEveryone}</th>
              {cells(total)}
            </tr>
          </tfoot>
        </table>
      </NumberTable>
      {summed && <p className="hint">{t.resSummed}</p>}
    </section>
  );
}

export const Without = ({ children }: { children: ReactNode }) => <span className="muted">{children}</span>;

function Person({ person }: { person?: string }) {
  const { active } = useWorkspace();
  const asked = useResultPeriod();
  const query = new URLSearchParams(asked.query);
  if (person) query.set('person', person);
  const { value, current, failed, look } = useReport<PersonSummary>(
    asked.valid ? `/api/reports/summary?${query}` : null,
  );
  return (
    <>
      {person && value?.person.id === person && (
        <h2>
          <bdi>{value.person.name}</bdi>
        </h2>
      )}
      <PeriodChoice asked={asked} />
      {asked.valid && <Export kind="summary" query={query} />}
      {asked.valid && <ReportStatus report={value} failed={failed} retry={look} />}
      {asked.valid && value && (
        <div className="stack report" aria-busy={!current} key={active.id}>
          <Summary value={value} asked={asked} />
          <Method />
        </div>
      )}
    </>
  );
}

function Summary({ value, asked }: { value: PersonSummary; asked: Chosen }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, wait } = useFormats(active.time_zone);
  const { length, span, time } = useAttendanceFormats();
  const share = useShare();
  const { row, attendance, tasks, quality, person } = value;
  const opens = (figure: Figure, number: number, shown: ReactNode = count(number)) => (
    <Opens on={number > 0} to={listLink(asked.query, figure, { person: person.id, back: 'person' })}>
      {shown}
    </Opens>
  );
  const part = (title: string, figures: [label: string, value: ReactNode][], help?: ReactNode) => (
    <section className="section">
      <h2>{title}</h2>
      {help}
      <dl className="tally">
        {figures.map(([label, shown]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{shown}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const none = <Without>{t.repNone}</Without>;
  const speed = (
    figure: 'firstReplies' | 'laterReplies',
    { count: many, median, mean }: PersonSummary['first'],
  ) =>
    [
      [t[figureLabels[figure]], opens(figure, many)],
      [t.resMedian, median === null ? none : opens(figure, many, wait(median))],
      [t.resMean, mean === null ? none : opens(figure, many, wait(mean))],
    ] as [string, ReactNode][];
  if (value.period === 'shift' && !attendance?.shifts)
    return <p className="muted">{attendance ? t.resNoShift : t.resShiftsOff}</p>;
  return (
    <>
      {part(t.resTitle, [
        ...(['waits', 'inTime', 'late', 'unanswered'] as const).map((figure): [string, ReactNode] => [
          t[figureLabels[figure]],
          opens(figure, row[figure]),
        ]),
        [t.resShare, row.share === null ? none : opens('waits', row.waits, share(row.share, 1000))],
      ])}
      {part(
        t.targetDeals,
        [
          [t.targetDeals, opens('deals', row.deals)],
          [t.targetValue, row.target === null ? <Without>{t.targetNotSet}</Without> : count(row.target)],
          ...(row.reached === null
            ? []
            : [
                [t.targetReached, opens('deals', row.deals, share(row.reached, 1000))] as [string, ReactNode],
              ]),
        ],
        <NoTarget report={value} />,
      )}
      {attendance &&
        part(
          t.resAttendance,
          [
            [t.fileShifts, count(attendance.shifts)],
            [t.shiftNet, length(attendance.worked)],
            [t.shiftBreaks, length(attendance.breaks)],
            [t.shiftActive, length(attendance.active)],
            [t.shiftLost, length(attendance.disconnected)],
          ],
          value.period === 'shift' && (
            <ul className="small">
              {attendance.spans.map(({ from, until }) => (
                <li key={from}>
                  {until
                    ? span(from, until, value.from)
                    : fill(t.shiftRunning, { time: time(from, value.from) })}
                </li>
              ))}
            </ul>
          ),
        )}
      {part(t.resMessages, [
        [t[figureLabels.customers], opens('customers', value.customers)],
        [t[figureLabels.sent], opens('sent', value.sent)],
        [t[figureLabels.received], opens('received', value.received)],
      ])}
      {part(
        t.resTimes,
        [...speed('firstReplies', value.first), ...speed('laterReplies', value.later)].map(
          ([label, shown], index) => [
            index % 3 ? `${label} (${t[index < 3 ? 'resOfFirst' : 'resOfLater']})` : label,
            shown,
          ],
        ),
        <p className="hint">{t.resTimesHelp}</p>,
      )}
      {part(
        t.resTasks,
        (['done', 'planned', 'overdue', 'cancelled'] as const).map((state) => [
          t[figureLabels[state]],
          opens(state, tasks[state]),
        ]),
        <p className="hint">{t.resTasksHelp}</p>,
      )}
      {quality &&
        part(t.resQuality, [
          [t.resApproved, count(quality.approved)],
          [t.resScore, share(quality.score, 1000)],
        ])}
    </>
  );
}

function Method() {
  const t = useText();
  return (
    <details>
      <summary>{t.repHow}</summary>
      <ul className="method">
        {[t.resHowWait, t.resHowTime, t.resHowWho, t.repHowPhone, t.resHowDeal, t.resHowTarget].map(
          (line) => (
            <li key={line}>{line}</li>
          ),
        )}
      </ul>
    </details>
  );
}
