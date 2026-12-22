import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { overview, reportFilters } from '../../../../src/reporting';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const actor = await requireUser(request);
    return overview(actor.id, workspace, reportFilters(new URL(request.url).searchParams));
  });
}
