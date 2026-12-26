import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { facts } from './facts.ts';
import { factValues, periodOf, previousOf, requireReader, type ReportFilters } from './filters.ts';
import { seen } from '../views.ts';

export type LossRow = {
  reason: string;
  /** What a list of these deals is asked for by. The name beside it is for people. */
  item: string | null;
  product: string | null;
  /** What else was in the last offer. Each deal counts once, however many items it had. */
  also: { item: string; product: string }[];
  campaignKey: string | null;
  campaign: string | null;
  /** The stage the deal was lost from. Null when the log did not keep it. */
  stageId: string | null;
  stage: string | null;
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

/** Every combination that occurred, so the reader can compare in every way without asking again. */
const counted = `with ${facts} select l.reason,l.items->0->>'item' item,l.items->0->>'product' product,l.items-0 also,l.campaign_key "campaignKey",l.campaign,l.stage_id "stageId",l.stage,
    l.journey,s.name staff,l.staff "staffId",count(*)::int lost,
    (count(*) filter (where l.reopened))::int reopened,(count(*) filter (where l.recovered is not null))::int recovered
  from lost l left join memberships s on s.workspace_id=$1 and s.user_id=l.staff group by 1,2,3,4,5,6,7,8,9,10,11
  order by lost desc,1,3,6,9,10,2,4,5,7,11`;

export function lossReport(actor: string, workspace: string, { compare, ...filters }: ReportFilters) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<LossReport> => {
      const { time_zone: zone } = await requireReader(tx, workspace, actor);
      await seen(tx, workspace, actor, 'list', 'losses');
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
