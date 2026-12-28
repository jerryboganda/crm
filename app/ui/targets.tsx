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
import { Empty, Skeleton } from './empty';
import { Export } from './export';
import { Fold } from './fold';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { PeriodBar } from './period';
import { fill, useText } from './preferences';
import { useShare } from './reports/frame';
import { Opens } from './reports/result-period';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { ShareBar, State } from './toolbar';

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
  const both = (row: TargetRow, deals: ReactNode, value: ReactNode) =>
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
  const far = (words: string, reached: number) => (
    <>
      {words}
      <ShareBar share={reached / 1000} good={reached >= 1000} />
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
              ? far(share(deals, 1000), deals)
              : far(`${t.targetDeals}: ${share(deals, 1000)}`, deals),
          value === null
            ? null
            : deals === null
              ? far(share(value, 1000), value)
              : far(`${t.targetNet}: ${share(value, 1000)}`, value),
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
        <div className="panel">
          <Empty icon="lock" title={t.denied} />
        </div>
      </Page>
    );
  return <Shown />;
}

function Shown() {
  const t = useText();
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(known);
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
  return (
    <Page
      title={t.targetsTitle}
      note={shown && !shown.wide ? t.targetsOwnHelp : t.targetsHelp}
      back={{ href: '/sales', label: t.backToSales }}
      actions={
        shown?.mayChange && (
          <Link className="button quiet" href="/settings/targets">
            <Icon name="target" size={20} />
            {t.targetsSet}
          </Link>
        )
      }
    >
      <PeriodBar
        label={t.targetPeriod}
        periods={targetPeriods}
        period={period}
        from={from}
        through={through}
        today={today}
        onPeriod={(name) => choose({ period: name === 'month' ? '' : name })}
        onDay={(next) => choose({ day: next })}
      >
        <Export kind="targets" query={new URLSearchParams({ period, day: from })} />
      </PeriodBar>
      {error && <LoadFault label={t.targetsLoadError} onRetry={retry} />}
      {!shown && !error && (
        <div className="panel">
          <Skeleton rows={5} label={t.loading} />
        </div>
      )}
      {shown && (
        <div className="stack report" aria-busy={!value}>
          <Results results={shown} />
          {shown.commission && (
            <CommissionOf commission={shown.commission} wide={shown.wide} results={shown} />
          )}
          <Fold label={t.repHow} icon="chevron" look="text">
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
          </Fold>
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
  const lead = wide ? rows.find(({ kind }) => kind === 'everyone') : rows[0];
  return (
    <>
      {lead && <Lead row={lead} figures={figures} own={!wide} />}
      {wide && (
        <>
          <section className="panel record-part" aria-label={t.targetPeople}>
            <h2>{t.targetPeople}</h2>
            <Table name={t.targetPeople} rows={people} figures={figures} />
          </section>
          <section className="panel record-part" aria-label={t.targetTeams}>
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
      )}
    </>
  );
}

/** The whole business, or the reader alone: what came in, how far that is, and the rest beside it. */
function Lead({ row, figures, own }: { row: TargetRow; figures: Figure[]; own: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const share = useShare();
  const { target, reached } = row;
  const goals = [
    {
      of: reached.deals,
      name: t.targetDeals,
      aim: target?.deals ? count(target.deals) : '',
    },
    { of: reached.value, name: t.targetNet, aim: target?.value ? money(target.value, target.currency) : '' },
  ].filter((goal): goal is typeof goal & { of: number } => goal.of !== null);
  const net = figures.find(({ label }) => label === 'targetNet')!;
  const rest = figures.filter(
    ({ label }) =>
      !['targetNet', 'targetReached', goals.length ? 'targetValue' : 'targetLeft'].includes(label),
  );
  return (
    <section
      className={`panel target-lead ${own ? 'is-own' : ''}`}
      aria-label={own ? t.targetReached : t.targetBusiness}
    >
      <div>
        <p className="muted">{own ? t.targetNet : `${t.targetBusiness} · ${t.targetNet}`}</p>
        <div className="target-sum">{net.show(row)}</div>
      </div>
      {goals.map(({ of, name, aim }) => (
        <div key={name} className="target-goal">
          <p>
            <strong>{`${name}: ${share(of, 1000)}`}</strong>{' '}
            <span className="muted">{fill(t.targetReachedOf, { target: aim })}</span>
          </p>
          <ShareBar share={of / 1000} good={of >= 1000} />
        </div>
      ))}
      <dl className="facts is-pairs">
        {rest.map(({ label, show }) => (
          <div key={label}>
            <dt>{t[label]}</dt>
            <dd>{show(row)}</dd>
          </div>
        ))}
      </dl>
    </section>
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
          <span className={row.kind === 'person' ? 'person' : undefined}>
            {row.kind === 'person' && (
              <span className="avatar" aria-hidden="true">
                {initials(row.name!)}
              </span>
            )}
            <bdi>{row.left ? fill(t.targetLeftPerson, { name: row.name! }) : row.name}</bdi>
          </span>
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
      <table className="numbers is-pinned is-dense">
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
    <section className="panel record-part" aria-label={t.commissionTitle}>
      <h2>{t.commissionTitle}</h2>
      <State tone={closed ? 'good' : 'wait'} icon={closed ? 'lock' : 'clock'}>
        {closed
          ? fill(t.commissionClosedBy, { name: closed.by, time: date(closed.at) })
          : t.commissionEstimate}
      </State>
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
            <Icon name="lock" size={20} />
            {t.commissionClose}
          </button>
        </div>
      )}
    </section>
  );
}
