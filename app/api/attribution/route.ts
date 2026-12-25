import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { matchAction, matchOrder, orderEvidence } from '../../../src/reports/evidence';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return orderEvidence(id, workspace, new URL(request.url).searchParams.get('order') ?? '');
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return matchOrder(id, workspace, matchAction.parse(JSON.parse(await rawBody(request))));
  });
}
