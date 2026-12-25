import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { type Age, facts } from './facts.ts';
import { factValues, periodOf, requireReader, type ReportFilters } from './filters.ts';

export type StandingRow = {
  stageId: string;
  /** The kind of stage, for the order and for a stage that is hidden now. */
  stage: string;
  age: Age;
  deals: number;
  /** Those that nobody planned anything for. */
  idle: number;
};
export type StalledReport = { timeZone: string; generatedAt: string; rows: StandingRow[] };

/** Every open deal by its stage and by how long it has been there, as things stand now. */
export function stalledReport(actor: string, workspace: string, { compare, ...filters }: ReportFilters) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<StalledReport> => {
      const { time_zone: zone } = await requireReader(tx, workspace, actor);
      const { rows } = await tx.query<StandingRow>(
        `with ${facts} select stage_id "stageId",stage,age,count(*)::int deals,(count(*) filter (where idle))::int idle
           from standing group by 1,2,3 order by 1,3`,
        factValues(workspace, zone, periodOf(filters, zone)),
      );
      return { timeZone: zone, generatedAt: new Date().toISOString(), rows };
    },
    'report.stalled',
  );
}
