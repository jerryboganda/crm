import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { facts } from './facts.ts';
import { factValues, periodOf, previousOf, requireReader, type ReportFilters } from './filters.ts';

export type LossRow = {
  reason: string;
  product: string | null;
  journey: string | null;
  staff: string | null;
  staffId: string | null;
  lost: number;
  reopened: number;
  recovered: number;
};
export type LossReport = {
  from: string;
  through: string;
  timeZone: string;
  generatedAt: string;
  rows: LossRow[];
  previous?: { from: string; through: string; reasons: Record<string, number> };
};

/** Every combination that occurred, so the reader can compare by item, by source or by person without asking again. */
const counted = `with ${facts} select l.reason,l.product,l.journey,s.name staff,l.staff "staffId",count(*)::int lost,
    (count(*) filter (where l.reopened))::int reopened,(count(*) filter (where l.recovered is not null))::int recovered
  from lost l left join memberships s on s.workspace_id=$1 and s.user_id=l.staff group by 1,2,3,4,5 order by lost desc,1,2,3,4,5`;

export function lossReport(actor: string, workspace: string, { compare, ...filters }: ReportFilters) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<LossReport> => {
      const { time_zone: zone } = await requireReader(tx, workspace, actor);
      const period = periodOf(filters, zone);
      const { rows } = await tx.query<LossRow>(counted, factValues(workspace, zone, period));
      const earlier = previousOf(period);
      const reasons: Record<string, number> = {};
      if (compare)
        for (const row of (await tx.query<LossRow>(counted, factValues(workspace, zone, earlier))).rows)
          reasons[row.reason] = (reasons[row.reason] ?? 0) + row.lost;
      return {
        from: period.from,
        through: period.through,
        timeZone: zone,
        generatedAt: new Date().toISOString(),
        rows,
        ...(compare && { previous: { from: earlier.from, through: earlier.through, reasons } }),
      };
    },
    'report.losses',
  );
}
