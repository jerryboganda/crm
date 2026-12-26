'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ChangedOrder, Saved, SavedReport } from '../../../src/reports/saved';
import { figureLabels } from '../../../src/reports/words';
import { useChoices } from '../choices';
import { Export } from '../export';
import { NumberTable } from '../number-table';
import { fill, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { useAttendanceFormats } from '../shift';
import { useDays, useReport, useShare } from './frame';
import { ChannelChoice, Opens, ResultPage } from './result-period';
import { ThreadLoader } from '../thread-line';
import { Without } from './results';

/** The totals that were saved after each day, next to what the same day comes to now. */
export function SavedDays() {
  const t = useText();
  return (
    <ResultPage
      title={t.resSaved}
      note={t.resSavedHelp}
      actions={
        <Link className="line-link" href="/overview/results">
          {t.recBack}
        </Link>
      }
    >
      <Days />
    </ResultPage>
  );
}

function Days() {
  const t = useText();
  const { chosen, choose } = useChoices(['day', 'channel']);
  const day = useDays();
  const query = new URLSearchParams(Object.entries(chosen).filter(([, value]) => value));
  const { value, current, failed, look } = useReport<Saved>(`/api/reports/saved?${query}`);
  return (
    <>
      {failed && (
        <div role="alert" className="row">
          <p>{t.repLoadError}</p>
          <button className="quiet" onClick={look}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !failed && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <div className="fields">
            <label className="short">
              {t.targetDay}
              <input
                type="date"
                value={chosen.day || value.day || ''}
                max={value.today}
                onChange={(event) => choose({ day: event.target.value })}
              />
            </label>
            <ChannelChoice chosen={chosen.channel} choose={(channel) => choose({ channel })} />
          </div>
          {value.day && (value.report || value.shifts.length > 0) && (
            <Export
              kind="saved"
              query={new URLSearchParams({ ...Object.fromEntries(query), day: value.day })}
            />
          )}
          <div className="stack report" aria-busy={!current}>
            {!value.day ? (
              <p className="muted">{t.resSavedNone}</p>
            ) : value.report ? (
              <section className="section" aria-label={day(value.day)}>
                <h2>{day(value.day)}</h2>
                <Report report={value.report} channel={value.channel} />
              </section>
            ) : (
              <p className="muted">{value.day >= value.today ? t.resSavedToday : t.resSavedMissing}</p>
            )}
            {value.shifts.length > 0 && (
              <section className="section" aria-label={t.resSavedShifts}>
                <h2>{t.resSavedShifts}</h2>
                {value.shifts.map((shift) => (
                  <Shift key={shift.id} report={shift} channel={value.channel} />
                ))}
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}

type Part = { report: SavedReport; channel: string | null };

function Shift({ report, channel }: Part) {
  const { span } = useAttendanceFormats();
  const name = report.rows[0]?.name;
  return (
    <details>
      <summary>
        <bdi>{name}</bdi> · {span(report.from, report.until, report.day)}
      </summary>
      <Report report={report} channel={channel} />
    </details>
  );
}

const moved = ({ original, present }: SavedReport['total']) =>
  JSON.stringify(original) !== JSON.stringify(present);

function Report({ report, channel }: Part) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { rows, total, summed, changes, savedAt } = report;
  const nothing =
    !changes.orders.length && !changes.hours.length && !changes.answered && ![total, ...rows].some(moved);
  return (
    <div className="stack saved-report">
      <p className="muted small">{fill(t.resSavedAt, { time: date(savedAt) })}</p>
      <Sides
        name={(report.shift && rows[0]?.name) || t.repEveryone}
        row={total}
        report={report}
        channel={channel}
      />
      {summed && total.original.target !== null && rows.length > 1 && <p className="hint">{t.resSummed}</p>}
      {nothing ? <p className="muted">{t.resUnchanged}</p> : <Changes report={report} />}
      {rows.length > 1 &&
        rows.map((row) => {
          const name = row.id
            ? row.left
              ? fill(t.repPersonLeft, { name: row.name! })
              : row.name!
            : t.repNobody;
          return (
            <details key={row.id ?? 'none'}>
              <summary>
                <bdi>{name}</bdi>
                {moved(row) && <span className="muted"> · {t.resMoved}</span>}
              </summary>
              <Sides name={name} row={row} report={report} channel={channel} />
            </details>
          );
        })}
    </div>
  );
}

/** Each figure as it was saved, what was added or taken away since, and what it is now. */
function Sides({ name, row, report, channel }: Part & { name: string; row: SavedReport['total'] }) {
  const t = useText();
  const { kind, id, original, present } = row;
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const { length } = useAttendanceFormats();
  const share = useShare();
  type Line = {
    label: string;
    figure?: 'waits' | 'inTime' | 'late' | 'unanswered' | 'deals' | 'orders';
    currency?: string;
    was: number | null;
    now: number | null;
    show: (value: number) => ReactNode;
  };
  const net = (side: typeof original, currency: string) => {
    const pile = side.money.find((one) => one.currency === currency);
    return pile ? pile.gross - pile.refunds : 0;
  };
  const currencies = [
    ...new Set([...original.money, ...present.money].map(({ currency }) => currency)),
  ].sort();
  const lines: Line[] = [
    ...(['waits', 'inTime', 'late', 'unanswered'] as const).map((figure) => ({
      label: t[figureLabels[figure]],
      figure,
      was: original[figure],
      now: present[figure],
      show: count,
    })),
    {
      label: t.resShare,
      figure: 'waits',
      was: original.share,
      now: present.share,
      show: (value) => share(value, 1000),
    },
    { label: t.targetDeals, figure: 'deals', was: original.deals, now: present.deals, show: count },
    ...(original.target === null
      ? []
      : ([
          { label: t.targetValue, was: original.target, now: present.target, show: count },
          {
            label: t.targetReached,
            figure: 'deals',
            was: original.reached,
            now: present.reached,
            show: (value) => share(value, 1000),
          },
        ] as Line[])),
    ...currencies.map((currency): Line => ({
      label: currencies.length > 1 ? `${t.net} (${currency})` : t.net,
      figure: 'orders',
      currency,
      was: net(original, currency),
      now: net(present, currency),
      show: (value) => <bdi>{money(value, currency)}</bdi>,
    })),
    ...(original.worked === null && present.worked === null
      ? []
      : [{ label: t.shiftNet, was: original.worked, now: present.worked, show: length } as Line]),
  ];
  /** A net of nought can still stand for orders, and a share of nought for waits. */
  const counts = ({ figure, currency }: Line, side: 'original' | 'present') =>
    figure === 'orders'
      ? row[side].money.some((one) => one.currency === currency)
      : !!figure && row[side][figure] > 0;
  const link = ({ figure, currency }: Line, side: 'original' | 'present') =>
    `/overview/results/list?${new URLSearchParams({
      snapshot: report.id,
      side,
      figure: figure!,
      on: report.day,
      ...(kind !== 'everyone' && { person: id ?? 'none' }),
      ...(channel && { channel }),
      ...(currency && { currency }),
    })}`;
  const none = <Without>{t.repNone}</Without>;
  const cell = (line: Line, value: number | null, side: 'original' | 'present') =>
    value === null ? (
      none
    ) : (
      <Opens on={counts(line, side)} to={link(line, side)}>
        {line.show(value)}
      </Opens>
    );
  return (
    <NumberTable role="group" aria-label={name}>
      <table className="numbers is-pinned is-sides">
        <thead>
          <tr>
            {[name, t.resOriginal, t.resChange, t.resPresent].map((heading) => (
              <th scope="col" key={heading}>
                <bdi>{heading}</bdi>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const by = (line.now ?? 0) - (line.was ?? 0);
            return (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td>{cell(line, line.was, 'original')}</td>
                <td>
                  {by === 0 ? (
                    <Without>{t.resSame}</Without>
                  ) : (
                    <bdi>
                      {by > 0 ? '+' : '\u2212'}
                      {line.show(Math.abs(by))}
                    </bdi>
                  )}
                </td>
                <td>{cell(line, line.now, 'present')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </NumberTable>
  );
}

function Changes({ report: { changes } }: { report: SavedReport }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { length } = useAttendanceFormats();
  const { orders, hours, answered } = changes;
  if (!orders.length && !hours.length && !answered) return null;
  return (
    <div className="stack tight">
      <h3>{t.resChanged}</h3>
      <ul className="lines">
        {orders.map((order) => (
          <li key={order.ref}>
            {order.conversation ? (
              <Link className="line line-wraps" href={conversationLink(order.conversation)} prefetch={false}>
                <Order order={order} />
              </Link>
            ) : (
              <div className="line line-wraps">
                <Order order={order} />
              </div>
            )}
          </li>
        ))}
        {hours.map(({ shift, person, was, now, correction }) => (
          <li key={shift} className="line line-wraps">
            <span className="stack tight">
              <strong>
                <bdi>{person.name}</bdi>
              </strong>
              {correction && (
                <span className="small muted">
                  {fill(t.shiftApprovedBy, { name: correction.by, time: date(correction.at) })}
                  {' · '}
                  <bdi>{correction.reason}</bdi>
                </span>
              )}
            </span>
            <span>{fill(t.resHoursNow, { was: length(was), now: length(now) })}</span>
          </li>
        ))}
        {answered > 0 && (
          <li className="line">
            <span>{t.resAnswered}</span>
            <strong>{count(answered)}</strong>
          </li>
        )}
      </ul>
    </div>
  );
}

function Order({ order: { name, customer, currency, amount, was, now } }: { order: ChangedOrder }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const owner = ({ staff, outside }: ChangedOrder['now']) =>
    outside ? t.resOutside : (staff ?? t.repNobody);
  return (
    <>
      <span className="stack tight">
        <strong className={customer === null ? 'muted' : undefined}>
          <bdi>{customer ?? t.resHidden}</bdi>
        </strong>
        <span className="small muted">
          <bdi>{name}</bdi> · <bdi>{money(amount, currency)}</bdi>
        </span>
      </span>
      <span className="stack tight">
        {!was && <span>{t.resNotSaved}</span>}
        {was && was.refunded !== now.refunded && (
          <span>
            {fill(t.resRefundNow, { was: money(was.refunded, currency), now: money(now.refunded, currency) })}
          </span>
        )}
        {was && (was.staff !== now.staff || was.outside !== now.outside) && (
          <span>{fill(t.resOwnerNow, { was: owner(was), now: owner(now) })}</span>
        )}
      </span>
    </>
  );
}
