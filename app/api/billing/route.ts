import { requireUser } from '../../../src/auth';
import { actBilling, billingAction, readBilling } from '../../../src/billing';
import { jsonRoute, rawBody, uuid } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, false);
    return readBilling((await requireUser(request)).id, uuid.parse(workspace));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const owner = await requireUser(request);
    return actBilling(owner, uuid.parse(workspace), billingAction.parse(JSON.parse(await rawBody(request))));
  });
}
