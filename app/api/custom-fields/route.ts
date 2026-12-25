import { requireUser } from '../../../src/auth';
import { customFieldAction, customFields } from '../../../src/custom-fields';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return customFields((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    const action = customFieldAction.parse(JSON.parse(await rawBody(request, 65_536)));
    return customFields(actor, workspace, action);
  });
}
