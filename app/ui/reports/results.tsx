'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { Figure, PersonSummary, ResultRow, TeamResults } from '../../../src/reports/results';
import { figureLabels } from '../../../src/reports/words';
import { Empty } from '../empty';
import { Export } from '../export';
import { Fold } from '../fold';
import { Icon, type IconName } from '../icons';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { useAttendanceFormats } from '../shift';
import { ShareBar } from '../toolbar';
import { Block, Face, ReportStatus, useReport, useShare } from './frame';
import { type Chosen, listLink, Opens, PeriodChoice, ResultPage, useResultPeriod } from './result-period';

/** Leaders get the table of their people. Everyone else gets their own work. */
export function ResultReport() {
  const { active } = useWorkspace();
  const leads = active.role === 'owner' || active.role === 'manager';
  const asked = useResultPeriod();
  return (
    <ResultPage
      actions={
        <>
          {asked.valid && <Export kind={leads ? 'results' : 'summary'} query={asked.query} />}
          <SavedLink />
        </>
      }
    >
      {leads ? <Team asked={asked} /> : <Person asked={asked} />}
    </ResultPage>
  );
}

export function PersonResults({ person }: { person: string }) {
  const t = useText();
  const asked = useResultPeriod();
  const kept = new URLSearchParams(Object.entries(asked.chosen).filter(([, value]) => value));
  const [name, setName] = useState<string>();
  return (
    <ResultPage
      title={name ?? t.resPerson}
      note={name && t.resPerson}
      back={{ href: `/overview/results${kept.size ? `?${kept}` : ''}`, label: t.recBack }}
      actions={
        asked.valid && (
          <Export
            kind="summary"
            query={new URLSearchParams({ ...Object.fromEntries(asked.query), person })}
          />
        )
      }
    >
      <Person asked={asked} person={person} onName={setName} />
    </ResultPage>
  );
}

function SavedLink() {
  const t = useText();
  return (
    <Link className="button quiet" href="/overview/results/saved">
      <Icon name="history" size={20} />
      {t.resSaved}
    </Link>
  );
}

function Team({ asked }: { asked: Chosen }) {
  const { query, valid } = asked;
  const { value, current, failed, look } = useReport<TeamResults>(
    valid ? `/api/reports/results?${query}` : null,
  );
  return (
    <>
      <PeriodChoice asked={asked} />
      {valid && <ReportStatus report={value} failed={failed} retry={look} />}
      {valid && value && (
        <div className="stack report" aria-busy={!current}>
          {value.period === 'shift' && !value.rows.length ? (
            <NoShift used={!!value.shifts} />
          ) : (
            <>
              <Split row={value.total} report={value} to={(figure) => listLink(query, figure)} />
              <Table report={value} asked={asked} />
            </>
          )}
          <Method />
        </div>
      )}
    </>
  );
}

function NoShift({ used }: { used: boolean }) {
  const t = useText();
  return <Empty icon="clock" title={used ? t.resNoShift : t.resShiftsOff} />;
}

const parts = [
  { figure: 'inTime', look: 'is-good' },
  { figure: 'late', look: 'is-late-part' },
  { figure: 'unanswered', look: 'is-hollow' },
] as const;

/** Everyone who waited for an answer, in one bar, and beside it how far the deals came. */
function Split({
  row,
  report,
  to,
}: {
  row: ResultRow;
  report: Pick<TeamResults, 'period' | 'channel'>;
  to: (figure: Figure) => string;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const share = useShare();
  return (
    <Block title={t.resSplit} className="split-hero">
      <div className="pair">
        {row.waits > 0 ? (
          <div className="stack">
            <p className="figure-line">
              <Link className="figure" href={to('waits')} prefetch={false}>
                {share(row.share ?? 0, 1000)}
              </Link>
              <span>{t.resShare}</span>
            </p>
            <div className="split-bar" aria-hidden="true">
              {parts.map(
                ({ figure, look }) =>
                  row[figure] > 0 && <i key={figure} className={look} style={{ flexGrow: row[figure] }} />,
              )}
            </div>
            <dl className="split-legend">
              {parts.map(({ figure, look }) => (
                <div key={figure}>
                  <dt>
                    <i className={look} aria-hidden="true" />
                    {t[figureLabels[figure]]}
                  </dt>
                  <dd>
                    <Opens on={row[figure] > 0} to={to(figure)}>
                      {count(row[figure])}
                    </Opens>
                    <span className="small muted">{share(row[figure], row.waits)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <Empty icon="chat" title={t.resSplitNone} />
        )}
        <div className="stack">
          <dl className="tally">
            <div>
              <dt>{t.targetDeals}</dt>
              <dd>
                <Opens on={row.deals > 0} to={to('deals')}>
                  {count(row.deals)}
                </Opens>
              </dd>
            </div>
            <div>
              <dt>{t.targetValue}</dt>
              <dd>{row.target === null ? <Without>{t.targetNotSet}</Without> : count(row.target)}</dd>
            </div>
            {row.reached !== null && (
              <div>
                <dt>{t.targetReached}</dt>
                <dd>
                  <Opens on={row.deals > 0} to={to('deals')}>
                    {share(row.reached, 1000)}
                  </Opens>
                </dd>
              </div>
            )}
          </dl>
          {row.reached !== null && <ShareBar share={row.reached / 1000} good={row.reached >= 1000} />}
          <NoTarget report={report} />
        </div>
      </div>
    </Block>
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
  const { rows, total, summed, shifts, from } = report;
  const columns: {
    figure?: Figure;
    label: string;
    show: (row: ResultRow) => ReactNode;
    /** Drawn under the figure, for the two columns people are compared by. */
    bar?: (row: ResultRow) => number | null;
    good?: boolean;
  }[] = [
    ...(['waits', 'inTime', 'late', 'unanswered'] as const).map((figure) => ({
      figure,
      label: t[figureLabels[figure]],
      show: (row: ResultRow) => count(row[figure]),
    })),
    {
      figure: 'waits',
      label: t.resShare,
      show: (row) => (row.share === null ? <Without>{t.repNone}</Without> : share(row.share, 1000)),
      bar: (row) => row.share,
      good: true,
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
      bar: (row) => row.reached,
    },
    ...(shifts
      ? [{ label: t.shiftNet, show: (row: ResultRow) => row.worked !== null && length(row.worked) }]
      : []),
  ];
  const cells = (row: ResultRow) =>
    columns.map(({ figure, label, show, bar, good }) => {
      const shown = show(row);
      const drawn = bar?.(row) ?? null;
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
          {drawn !== null && <ShareBar share={drawn / 1000} good={good} />}
        </td>
      );
    });
  return (
    <Block label={t.resTitle}>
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
                  <span className="person">
                    {row.name && <Face name={row.name} />}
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
                  </span>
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
    </Block>
  );
}

export const Without = ({ children }: { children: ReactNode }) => <span className="muted">{children}</span>;

function Person({
  asked,
  person,
  onName,
}: {
  asked: Chosen;
  person?: string;
  /** Tells the page whose results these are, once they are here. */
  onName?: (name: string) => void;
}) {
  const { active } = useWorkspace();
  const query = new URLSearchParams(asked.query);
  if (person) query.set('person', person);
  const { value, current, failed, look } = useReport<PersonSummary>(
    asked.valid ? `/api/reports/summary?${query}` : null,
  );
  const name = person && value?.person.id === person ? value.person.name : undefined;
  useEffect(() => {
    if (name) onName?.(name);
  }, [name, onName]);
  return (
    <>
      <PeriodChoice asked={asked} />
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
  const part = (
    title: string,
    icon: IconName,
    figures: [label: string, value: ReactNode][],
    help?: string,
    above?: ReactNode,
  ) => (
    <Block title={title} icon={icon} note={help}>
      {above}
      <dl className="tally">
        {figures.map(([label, shown]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{shown}</dd>
          </div>
        ))}
      </dl>
    </Block>
  );
  const none = <Without>{t.repNone}</Without>;
  if (value.period === 'shift' && !attendance?.shifts) return <NoShift used={!!attendance} />;
  return (
    <>
      <Split
        row={row}
        report={value}
        to={(figure) => listLink(asked.query, figure, { person: person.id, back: 'person' })}
      />
      <div className="pair">
        {part(t.resMessages, 'chat', [
          [t[figureLabels.waits], opens('waits', row.waits)],
          [t[figureLabels.customers], opens('customers', value.customers)],
          [t[figureLabels.sent], opens('sent', value.sent)],
          [t[figureLabels.received], opens('received', value.received)],
        ])}
        <Block title={t.resTimes} icon="history" note={t.resTimesHelp} className="is-double">
          <NumberTable role="group" aria-label={t.resTimes}>
            <table className="numbers">
              <thead>
                <tr>
                  <td />
                  {[t.repGroupReplies, t.resMedian, t.resMean].map((label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['firstReplies', value.first],
                    ['laterReplies', value.later],
                  ] as const
                ).map(([figure, { count: many, median, mean }]) => (
                  <tr key={figure}>
                    <th scope="row">{t[figureLabels[figure]]}</th>
                    <td>{opens(figure, many)}</td>
                    <td>{median === null ? none : opens(figure, many, wait(median))}</td>
                    <td>{mean === null ? none : opens(figure, many, wait(mean))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </NumberTable>
        </Block>
        {part(
          t.resTasks,
          'calendar',
          (['done', 'planned', 'overdue', 'cancelled'] as const).map((state) => [
            t[figureLabels[state]],
            state === 'overdue' && tasks.overdue > 0 ? (
              <span className="overdue">
                <Icon name="alert" size={18} />
                {opens(state, tasks[state])}
              </span>
            ) : (
              opens(state, tasks[state])
            ),
          ]),
          t.resTasksHelp,
        )}
        {attendance &&
          part(
            t.resAttendance,
            'clock',
            [
              [t.fileShifts, count(attendance.shifts)],
              [t.shiftNet, length(attendance.worked)],
              [t.shiftBreaks, length(attendance.breaks)],
              [t.shiftActive, length(attendance.active)],
              [t.shiftLost, length(attendance.disconnected)],
            ],
            undefined,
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
        {quality &&
          part(t.resQuality, 'star', [
            [t.resApproved, count(quality.approved)],
            [t.resScore, share(quality.score, 1000)],
          ])}
      </div>
    </>
  );
}

function Method() {
  const t = useText();
  return (
    <Fold label={t.repHow} icon="chevron" look="text">
      <ul className="method">
        {[t.resHowWait, t.resHowTime, t.resHowWho, t.repHowPhone, t.resHowDeal, t.resHowTarget].map(
          (line) => (
            <li key={line}>{line}</li>
          ),
        )}
      </ul>
    </Fold>
  );
}
