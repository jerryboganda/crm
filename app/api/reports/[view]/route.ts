import { requireUser } from '../../../../src/auth';
import { ClientError, jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';
import { advertLevel, advertReport } from '../../../../src/reports/adverts';
import { campaignNames, campaignReport } from '../../../../src/reports/campaigns';
import { fromQuery, reportFilters } from '../../../../src/reports/filters';
import { lossReport } from '../../../../src/reports/losses';
import { overview } from '../../../../src/reports/overview';
import { recordFilters, reportRecords } from '../../../../src/reports/records';
import { stalledReport } from '../../../../src/reports/stalled';

export const dynamic = 'force-dynamic';

const views = { overview, campaigns: campaignReport, losses: lossReport, stalled: stalledReport };

export function GET(request: Request, { params }: { params: Promise<{ view: string }> }) {
  return jsonRoute(async () => {
    const { view } = await params;
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = new URL(request.url).searchParams;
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
