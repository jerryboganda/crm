import { actAdAccounts, adAccountAction, readAdAccounts } from '../../../src/ad-accounts';
import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return readAdAccounts(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actAdAccounts(id, workspace, adAccountAction.parse(JSON.parse(await rawBody(request))));
  });
}
