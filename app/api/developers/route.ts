import { requireUser } from '../../../src/auth';
import { developerAction, developers } from '../../../src/developers';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return developers((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    return developers(actor.id, workspace, developerAction.parse(JSON.parse(await rawBody(request))));
  });
}
