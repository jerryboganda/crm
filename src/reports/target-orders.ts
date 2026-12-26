import { z } from 'zod';
import { isOwnTeam, membership, readsInbox, teamOf } from '../access.ts';
import { commissionOrders, day, subject } from '../commission.ts';
import { scoped } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { periodOf, targetPeriods } from '../target-periods.ts';
import { businessDay, sightOf } from '../targets.ts';
import { seen } from '../views.ts';
import { boundsOf, describe, peopleOf, workItems } from './results.ts';
import { dealsIn } from './work.ts';

const targetOrderFigures = ['deals', 'orders', 'refunds', 'commission'] as const;
export type TargetOrderFigure = (typeof targetOrderFigures)[number];
export const targetOrderFilters = z
  .object({
    figure: z.enum(targetOrderFigures),
    period: z.enum(targetPeriods),
    day,
    /** A person, a team, or `none` for sales that nobody is credited with. Neither is the whole business. */
    ...subject,
    /** Commission has a line for each currency. */
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    cursor: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
  .refine(({ person, team }) => !person || !team)
  .refine(
    ({ figure, period, person, currency }) =>
      figure !== 'commission' || (period === 'month' && person && person !== 'none' && currency),
  );

/** Exactly the orders behind one figure of the targets page, for whoever sees that figure there. */
export function targetOrders(
  actor: string,
  workspace: string,
  { figure, period, day: chosen, person, team, currency, cursor }: z.infer<typeof targetOrderFilters>,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor, false);
      const sight = sightOf(member);
      const people = await peopleOf(tx, workspace, actor, sight);
      const who = people.find(({ id }) => id === person);
      const { rows: teams } = team
        ? await tx.query<{ name: string }>(
            `select t.name from teams t where t.workspace_id=$1 and t.id=$2 and t.archived_at is null and ${isOwnTeam('t')}`,
            [workspace, team],
          )
        : { rows: [] };
      const inSight =
        person && person !== 'none' ? who : team ? sight !== 'own' && teams[0] : sight === 'all';
      // What somebody earns is for them and for whoever runs the work or the books.
      const paid = figure !== 'commission' || member.role !== 'agent' || person === actor;
      if (!inSight || !paid) throw new ClientError(404, 'missing');
      await seen(tx, workspace, actor, 'list', 'targets');

      const { zone } = await businessDay(tx, workspace);
      const { from, through } = periodOf(period, chosen);
      const bounds = await boundsOf(tx, zone, from, through);
      let deals = await dealsIn(tx, workspace, bounds.from, bounds.until);
      if (figure === 'commission') {
        const kept = await commissionOrders(tx, workspace, { from, through, zone }, person!, currency!);
        // A month that was closed counts what was left of each sale on that day, for whoever had it then.
        deals = deals.flatMap((deal) => {
          const net = kept.get(deal.ref);
          return net === undefined ? [] : [{ ...deal, staff: person!, refunded: deal.amount - net }];
        });
      } else if (person) deals = deals.filter(({ staff }) => staff === (person === 'none' ? null : person));
      else if (team) {
        const { rows } = await tx.query<{ id: string }>(
          `select c.id from conversations c where c.workspace_id=$1 and c.id=any($2::uuid[]) and ${teamOf('c')}=$3`,
          [workspace, deals.map(({ conversation }) => conversation), team],
        );
        const ours = new Set(rows.map(({ id }) => id));
        deals = deals.filter(({ conversation }) => ours.has(conversation));
      }
      if (figure === 'refunds') deals = deals.filter(({ refunded }) => refunded > 0);
      const counted = figure === 'deals' ? 'deals' : 'orders';
      const { rows, ...page } = await describe(
        tx,
        workspace,
        counted,
        workItems({ waits: [], deals }, counted),
        people,
        cursor,
      );
      return {
        period,
        from,
        through,
        person: who?.name ?? null,
        team: teams[0]?.name ?? null,
        ...page,
        // Whoever keeps the books knows the customers and opens no chats.
        rows: readsInbox(member.role) ? rows : rows.map((row) => ({ ...row, conversation_id: null })),
      };
    },
    'targets.orders',
  );
}
export type TargetOrderPage = Awaited<ReturnType<typeof targetOrders>>;
