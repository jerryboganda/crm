import type { Transaction } from '../db.ts';
import { waitsOf } from '../waits.ts';

export const waitKinds = ['inTime', 'late', 'unanswered'] as const;
export type WaitKind = (typeof waitKinds)[number];
/** One time that a customer needed a person, and whose it was. */
export type WorkWait = {
  conversation: string;
  channel: string;
  since: string;
  /** Whoever replied. Without a reply, whoever had the chat when the wait ended, or has it now. */
  staff: string | null;
  kind: WaitKind;
  first: boolean;
  /** Working time in seconds, which is what the limit of the business is measured in. */
  seconds: number;
};
/** One paid order, credited to the owner of its sale. */
export type WorkDeal = {
  ref: string;
  conversation: string;
  channel: string;
  staff: string | null;
  at: string;
  amount: number;
  refunded: number;
  currency: string;
};
export type Work = { waits: WorkWait[]; deals: WorkDeal[] };
/** A stretch of time, of everyone or of one person. */
export type Window = { from: Date; until: Date; person?: string };

/**
 * Runs `work` as if the reader could open every chat. Whoever answered a chat keeps that answer in their figures after
 * the chat moved to somebody else, so what they may open is asked separately, by `openableOf`.
 */
export async function everywhere<Result>(tx: Transaction, work: () => Promise<Result>) {
  const { rows } = await tx.query<{ scope: string | null }>("select current_setting('crm.scope',true) scope");
  await tx.query("select set_config('crm.scope','all',true)");
  const result = await work();
  await tx.query("select set_config('crm.scope',$1,true)", [rows[0].scope ?? '']);
  return result;
}

export const covers = (windows: Window[], staff: string | null, at: string) =>
  windows.some(
    ({ from, until, person }) =>
      Date.parse(at) >= from.getTime() &&
      Date.parse(at) < until.getTime() &&
      (person === undefined || person === staff),
  );

/** The orders that were paid in between, each with the owner of its sale. */
export async function dealsIn(tx: Transaction, workspace: string, from: Date, until: Date) {
  const { rows } = await tx.query<Omit<WorkDeal, 'at'> & { at: Date }>(
    `select o.ref,p.conversation_id conversation,c.channel,o.owner_id staff,o.settled_at at,q.amount::float8 amount,
         o.refunded::float8 refunded,q.currency
       from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
         join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
       where o.workspace_id=$1 and o.settled_at>=$2 and o.settled_at<$3 and o.settled_at<=now() order by o.settled_at,o.ref`,
    [workspace, from, until],
  );
  return rows.map((deal): WorkDeal => ({ ...deal, at: deal.at.toISOString() }));
}

/** What the team report and the saved totals count: the waits that began and the orders that were paid in between. */
export async function workIn(tx: Transaction, workspace: string, windows: Window[]): Promise<Work> {
  if (!windows.length) return { waits: [], deals: [] };
  const from = new Date(Math.min(...windows.map((one) => one.from.getTime())));
  const until = new Date(Math.max(...windows.map((one) => one.until.getTime())));
  const found = await everywhere(tx, () => waitsOf(tx, workspace, { from, until }));
  const { rows: places } = await tx.query<{ channel: string; holder: string | null }>(
    `select c.channel,case when before.at is not null then before.to_user when after.at is not null then after.from_user
         else c.assignee end holder
       from unnest($2::uuid[],$3::timestamptz[]) with ordinality i(id,until,place)
         join conversations c on c.workspace_id=$1 and c.id=i.id
         left join lateral (select l.at,l.to_user from conversation_transfers l where l.workspace_id=$1
           and l.conversation_id=i.id and l.at<i.until order by l.at desc limit 1) before on true
         left join lateral (select l.at,l.from_user from conversation_transfers l where l.workspace_id=$1
           and l.conversation_id=i.id and l.at>=i.until order by l.at limit 1) after on true
       order by i.place`,
    [workspace, found.map(({ conversation }) => conversation), found.map((wait) => wait.until)],
  );
  const deals = await dealsIn(tx, workspace, from, until);
  return {
    waits: found
      .map(({ conversation, since, reply, by, first, working, late }, place): WorkWait => ({
        conversation,
        channel: places[place].channel,
        since,
        // A reply from the business phone names nobody, so nobody gets it.
        staff: reply ? by : places[place].holder,
        kind: !reply ? 'unanswered' : late ? 'late' : 'inTime',
        first,
        seconds: working,
      }))
      .filter(({ staff, since }) => covers(windows, staff, since)),
    deals: deals.filter(({ staff, at }) => covers(windows, staff, at)),
  };
}

export type Figures = Record<WaitKind | 'waits' | 'deals', number> & {
  /** In tenths of a percent of all waits, rounded down. Null when nobody waited. */
  share: number | null;
  target: number | null;
  /** In tenths of a percent, rounded down so that 99.99% never reads as reached. Null without a target. */
  reached: number | null;
  /** What those orders brought in, each currency by itself. */
  money: { currency: string; gross: number; refunds: number }[];
};
/** A sale that was paid back in full is no deal. */
export const isDeal = ({ amount, refunded }: Pick<WorkDeal, 'amount' | 'refunded'>) => refunded < amount;

export function figuresOf({ waits, deals }: Work, target: number | null): Figures {
  const of = (kind: WaitKind) => waits.filter((wait) => wait.kind === kind).length;
  const counted = deals.filter(isDeal).length;
  const [inTime, late, unanswered] = waitKinds.map(of);
  const total = (currency: string, field: 'amount' | 'refunded') =>
    deals.reduce((sum, deal) => sum + (deal.currency === currency ? deal[field] : 0), 0);
  return {
    waits: waits.length,
    inTime,
    late,
    unanswered,
    share: waits.length ? Math.floor((inTime * 1000) / waits.length) : null,
    deals: counted,
    target,
    reached: target ? Math.floor((counted * 1000) / target) : null,
    money: [...new Set(deals.map(({ currency }) => currency))].sort().map((currency) => ({
      currency,
      gross: total(currency, 'amount'),
      refunds: total(currency, 'refunded'),
    })),
  };
}
