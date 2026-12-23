import { requireUser } from '../../../src/auth';
import { dataAction, businessData } from '../../../src/closure';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return businessData((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    return businessData(actor.id, workspace, dataAction.parse(JSON.parse(await rawBody(request))));
  });
}
