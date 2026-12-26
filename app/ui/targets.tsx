'use client';

import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import type { Commission } from '../../src/commission';
import { periodOf, targetPeriods, type TargetPeriod } from '../../src/target-periods';
import type { TargetOrderFigure } from '../../src/reports/target-orders';
import type { TargetRow, Targets } from '../../src/targets';
import type { en } from '../language';
import { useChoices } from './choices';
import { localOf } from './clock';
import { useRecord } from './data';
import { Export } from './export';
import { Page } from './frame';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
import { useDays, useShare } from './reports/frame';
import { Opens } from './reports/result-period';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { ThreadLoader } from './thread-line';

export const periodNames: Record<TargetPeriod, keyof typeof en> = {
  day: 'targetDay',
  week: 'targetWeek',
  month: 'targetMonth',
};
const known = ['period', 'day'] as const;

/** One figure of a row: its heading, what stands under it, and the sales behind it. */
type Figure = {
  label: keyof typeof en;
  show: (row: TargetRow) => ReactNode;
  behind?: (row: TargetRow) => TargetOrderFigure | false;
};

/** Where the sales behind a figure are listed. */
const ordersLink = (
  figure: TargetOrderFigure,
  { period, from }: Pick<Targets, 'period' | 'from'>,
  more: object,
) => `/overview/results/list?${new URLSearchParams({ of: 'targets', period, day: from, figure, ...more })}`;

function useFigures(results: Targets): Figure[] {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const share = useShare();
  const notSet = <span className="muted">{t.targetNotSet}</span>;
  /** A target can be a number of deals, a value or both, and each has its own line. */
  const both = (row: TargetRow, deals: string | null, value: string | null) =>
    row.kind === 'nobody' ? null : !row.target ? (
      notSet
    ) : (
      <>
        {deals !== null && <span className="stacked">{deals}</span>}
        {value !== null && (
          <span className="stacked">
            <bdi>{value}</bdi>
          </span>
        )}
      </>
    );
  const orders = ({ money: { gross }, apart }: TargetRow) => (gross > 0 || apart.length > 0) && 'orders';
  const deals = ({ deals }: TargetRow) => deals > 0 && 'deals';
  const figures: Figure[] = [
    {
      label: 'targetDeals',
      behind: deals,
      show: ({ deals }) => count(deals),
    },
    {
      label: 'targetNet',
      behind: orders,
      show: ({ money: { net, currency }, apart }) => (
        <>
          <bdi>{money(net, currency)}</bdi>
          {apart.map((other) => (
            <span className="hint" key={other.currency}>
              {fill(t.targetApart, { amount: money(other.gross - other.refunds, other.currency) })}
              {other.refunds > 0 &&
                ` (${fill(t.targetApartRefunds, { amount: money(other.refunds, other.currency) })})`}
            </span>
          ))}
        </>
      ),
    },
    {
      label: 'targetValue',
      show: (row) =>
        both(
          row,
          row.target?.deals ? fill(t.targetDealCount, { count: count(row.target.deals) }) : null,
          row.target?.value ? money(row.target.value, row.target.currency) : null,
        ),
    },
    {
      label: 'targetReached',
      // With a target for both there are two shares, and the deals and the revenue beside them open what each counts.
      behind: (row) => {
        if (!row.target || (row.target.deals && row.target.value)) return false;
        return row.target.deals ? deals(row) : !row.apart.length && orders(row);
      },
      show: (row) => {
        const { deals, value } = row.reached;
        // With both, the words say which share is which.
        return both(
          row,
          deals === null
            ? null
            : value === null
              ? share(deals, 1000)
              : `${t.targetDeals}: ${share(deals, 1000)}`,
          value === null
            ? null
            : deals === null
              ? share(value, 1000)
              : `${t.targetNet}: ${share(value, 1000)}`,
        );
      },
    },
    {
      label: 'targetLeft',
      show: (row) =>
        both(
          row,
          row.remaining.deals === null
            ? null
            : fill(t.targetDealCount, { count: count(row.remaining.deals) }),
          row.remaining.value === null ? null : money(row.remaining.value, row.money.currency),
        ),
    },
    {
      label: 'targetReceipts',
      // The list would hold the sales that stand apart, and this figure does not.
      behind: (row) => !row.apart.length && orders(row),
      show: ({ money: { gross, currency } }) => <bdi>{money(gross, currency)}</bdi>,
    },
    {
      label: 'targetRefunds',
      behind: ({ money: { refunds }, apart }) => !apart.length && refunds > 0 && 'refunds',
      show: ({ money: { refunds, currency } }) => <bdi>{money(refunds, currency)}</bdi>,
    },
  ];
  return figures.map(({ behind, show, ...figure }) => ({
    ...figure,
    show: (row) => {
      const kind = behind?.(row);
      const who =
        row.kind === 'nobody' ? { person: 'none' } : row.kind === 'everyone' ? {} : { [row.kind]: row.id! };
      return (
        <Opens on={!!kind} to={ordersLink(kind || 'orders', results, who)}>
          {show(row)}
        </Opens>
      );
    },
  }));
}

export function TargetResults() {
  const t = useText();
  // Support helps with the work and has no business with results or pay.
  if (useReadOnly())
    return (
      <Page title={t.targetsTitle}>
        <p>{t.denied}</p>
      </Page>
    );
  return <Shown />;
}

function Shown() {
  const t = useText();
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(known);
  const span = useDays();
  const period = targetPeriods.find((name) => name === chosen.period) ?? 'month';
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const day =
    /^\d{4}-\d\d-\d\d$/.test(chosen.day) && !Number.isNaN(Date.parse(chosen.day)) ? chosen.day : today;
  const { from, through } = periodOf(period, day);
  const { value, error, retry } = useRecord<Targets>(
    `/api/targets?${new URLSearchParams({ period, day: from })}`,
  );
  // The last figures stay while the next ones load, so the page does not jump.
  const last = useRef<Targets>(undefined);
  if (value) last.current = value;
  const shown = value ?? (error ? undefined : last.current);
  const go = (move: number) => choose({ day: periodOf(period, from, move).from });
  const current = from <= today && today <= through;
  return (
    <Page
      title={t.targetsTitle}
      note={shown && !shown.wide ? t.targetsOwnHelp : t.targetsHelp}
      actions={
        shown?.mayChange ? (
          <Link className="line-link" href="/settings/targets">
            {t.targetsSet}
          </Link>
        ) : (
          <Link className="line-link" href="/sales">
            {t.sales}
          </Link>
        )
      }
    >
      <div className="stack tight">
        <div className="switch is-fitted" role="group" aria-label={t.targetPeriod}>
          {targetPeriods.map((name) => (
            <button
              key={name}
              aria-pressed={period === name}
              onClick={() => choose({ period: name === 'month' ? '' : name })}
            >
              {t[periodNames[name]]}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="quiet" onClick={() => go(-1)}>
            {t.targetBack}
          </button>
          <button className="quiet" onClick={() => go(1)}>
            {t.targetOn}
          </button>
          {!current && (
            <button className="quiet" onClick={() => choose({ day: '' })}>
              {t.targetNow}
            </button>
          )}
        </div>
        <p role="status">
          <strong>
            {from === through ? span(from) : fill(t.targetSpan, { from: span(from), through: span(through) })}
          </strong>
          {current && <span className="muted"> {t.targetRunning}</span>}
        </p>
      </div>
      <Export kind="targets" query={new URLSearchParams({ period, day: from })} />
      {error && (
        <div role="alert" className="row">
          <p>{t.targetsLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!shown && !error && <ThreadLoader label={t.loading} />}
      {shown && (
        <div className="stack report" aria-busy={!value}>
          <Results results={shown} />
          {shown.commission && (
            <CommissionOf commission={shown.commission} wide={shown.wide} results={shown} />
          )}
          <details>
            <summary>{t.repHow}</summary>
            <ul className="method">
              {[
                t.targetHowDeals,
                t.targetHowNet,
                t.targetHowOwner,
                t.targetHowCurrency,
                t.targetHowShare,
              ].map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </Page>
  );
}

function Results({ results }: { results: Targets }) {
  const t = useText();
  const { rows, wide } = results;
  const figures = useFigures(results);
  const people = rows.filter(({ kind }) => kind !== 'team');
  const teams = rows.filter(({ kind }) => kind === 'team');
  if (!wide)
    return (
      <dl className="facts is-roomy">
        {rows.flatMap((row) =>
          figures.map(({ label, show }) => (
            <div key={label} className="contents">
              <dt>{t[label]}</dt>
              <dd>{show(row)}</dd>
            </div>
          )),
        )}
      </dl>
    );
  return (
    <>
      <section className="section" aria-label={t.targetPeople}>
        <h2>{t.targetPeople}</h2>
        <Table name={t.targetPeople} rows={people} figures={figures} />
      </section>
      <section className="section" aria-label={t.targetTeams}>
        <h2>{t.targetTeams}</h2>
        {teams.length ? (
          <>
            <p className="hint">{t.targetTeamHelp}</p>
            <Table name={t.targetTeams} rows={teams} figures={figures} />
          </>
        ) : (
          <p className="muted">{t.targetNoTeams}</p>
        )}
      </section>
    </>
  );
}

function Table({ name, rows, figures }: { name: string; rows: TargetRow[]; figures: Figure[] }) {
  const t = useText();
  const line = (row: TargetRow) => (
    <tr key={row.id ?? row.kind}>
      <th scope="row">
        {row.kind === 'nobody' ? (
          t.repNobody
        ) : row.kind === 'everyone' ? (
          t.targetBusiness
        ) : (
          <bdi>{row.left ? fill(t.targetLeftPerson, { name: row.name! }) : row.name}</bdi>
        )}
      </th>
      {figures.map(({ label, show }) => (
        <td key={label}>{show(row)}</td>
      ))}
    </tr>
  );
  const whole = rows.filter(({ kind }) => kind === 'everyone');
  return (
    <NumberTable role="group" aria-label={name}>
      <table className="numbers is-pinned">
        <thead>
          <tr>
            <th scope="col">{t.targetWho}</th>
            {figures.map(({ label }) => (
              <th scope="col" key={label}>
                {t[label]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows.filter(({ kind }) => kind !== 'everyone').map(line)}</tbody>
        {whole.length > 0 && <tfoot>{whole.map(line)}</tfoot>}
      </table>
    </NumberTable>
  );
}

function CommissionOf({
  commission: { closed, lines, mayClose },
  wide,
  results,
}: {
  commission: Commission;
  wide: boolean;
  results: Targets;
}) {
  const t = useText();
  const { active, busy, run, post, refresh, notify, ask } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const moved = lines.some(({ amount, now }) => now !== null && now !== amount);
  return (
    <section className="section" aria-label={t.commissionTitle}>
      <h2>{t.commissionTitle}</h2>
      <p>
        <strong>
          {closed
            ? fill(t.commissionClosedBy, { name: closed.by, time: date(closed.at) })
            : t.commissionEstimate}
        </strong>
      </p>
      {lines.length ? (
        <ul className="lines">
          {lines.map(({ user_id, name, currency, net, amount, now }) => (
            <li className="line" key={`${user_id} ${currency}`}>
              <span className="stack tight">
                {wide && (
                  <strong>
                    <bdi>{name}</bdi>
                  </strong>
                )}
                <span className="small muted">
                  {t.targetNet}:{' '}
                  <Opens on={net > 0} to={ordersLink('commission', results, { person: user_id, currency })}>
                    <bdi>{money(net, currency)}</bdi>
                  </Opens>
                </span>
                {now !== null && now !== amount && (
                  <span className="small is-late">
                    {fill(t.commissionSince, {
                      amount: `${now > amount ? '+' : '−'}${money(Math.abs(now - amount), currency)}`,
                    })}
                  </span>
                )}
              </span>
              <bdi className="money-sum">
                <Opens on={amount > 0} to={ordersLink('commission', results, { person: user_id, currency })}>
                  {money(amount, currency)}
                </Opens>
              </bdi>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t.commissionNone}</p>
      )}
      <p className="hint">
        {t.commissionRounding}
        {moved && ` ${t.commissionSinceHelp}`}
      </p>
      {mayClose && (
        <div>
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              void ask({
                title: t.commissionClose,
                detail: t.commissionCloseConfirm,
                confirm: t.commissionClose,
              }).then((agreed) => {
                if (agreed)
                  void run(async () => {
                    await post('/api/targets', { action: 'close-commission', month: results.from });
                    await refresh();
                    notify('saved');
                  });
              })
            }
          >
            {t.commissionClose}
          </button>
        </div>
      )}
    </section>
  );
}
