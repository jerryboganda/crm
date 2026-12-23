import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { actSpend, spendAction } from '../../../src/reports/spend';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actSpend(id, workspace, spendAction.parse(JSON.parse(await rawBody(request, 524_288))));
  });
}
