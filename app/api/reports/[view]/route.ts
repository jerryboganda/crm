import { requireUser } from '../../../../src/auth';
import { ClientError, jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';
import { advertLevel, advertReport } from '../../../../src/reports/adverts';
import { campaignNames, campaignReport } from '../../../../src/reports/campaigns';
import { fromQuery, reportFilters } from '../../../../src/reports/filters';
import { lossReport } from '../../../../src/reports/losses';
import { overview } from '../../../../src/reports/overview';
import { recordFilters, reportRecords } from '../../../../src/reports/records';
import {
  listFilters,
  personSummary,
  resultFilters,
  resultRecords,
  summaryFilters,
  teamResults,
} from '../../../../src/reports/results';
import { readSaved, savedFilters, savedListFilters, savedRecords } from '../../../../src/reports/saved';
import { stalledReport } from '../../../../src/reports/stalled';
import { targetOrderFilters, targetOrders } from '../../../../src/reports/target-orders';

export const dynamic = 'force-dynamic';

/** These are also for others than managers. Each checks who asks and what they may see. */
const results: Record<string, (user: string, workspace: string, asked: Record<string, string>) => unknown> = {
  results: (user, workspace, asked) => teamResults(user, workspace, resultFilters.parse(asked)),
  summary: (user, workspace, asked) => personSummary(user, workspace, summaryFilters.parse(asked)),
  'results-list': (user, workspace, asked) => resultRecords(user, workspace, listFilters.parse(asked)),
  saved: (user, workspace, asked) => readSaved(user, workspace, savedFilters.parse(asked)),
  'saved-list': (user, workspace, asked) => savedRecords(user, workspace, savedListFilters.parse(asked)),
  'target-list': (user, workspace, asked) => targetOrders(user, workspace, targetOrderFilters.parse(asked)),
};
const views = { overview, campaigns: campaignReport, losses: lossReport, stalled: stalledReport };

export function GET(request: Request, { params }: { params: Promise<{ view: string }> }) {
  return jsonRoute(async () => {
    const { view } = await params;
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = new URL(request.url).searchParams;
    if (Object.hasOwn(results, view)) return results[view](id, workspace, fromQuery(search));
    if (view === 'records') return reportRecords(id, workspace, recordFilters.parse(fromQuery(search)));
    if (view === 'names') return campaignNames(id, workspace);
    if (view === 'adverts') {
      const level = advertLevel.parse(search.get('level'));
      search.delete('level');
      return advertReport(id, workspace, reportFilters(search), level);
    }
    if (!Object.hasOwn(views, view)) throw new ClientError(404, 'missing');
    return views[view as keyof typeof views](id, workspace, reportFilters(search));
  });
}
