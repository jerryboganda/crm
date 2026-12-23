import { requireUser } from '../../../src/auth';
import { broadcastAction, broadcastFilters, broadcasts } from '../../../src/broadcasts';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = Object.fromEntries([...new URL(request.url).searchParams].filter(([, value]) => value));
    return broadcasts(id, workspace, broadcastFilters.parse(search));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const action = broadcastAction.parse(JSON.parse(await rawBody(request)));
    if (action.action === 'preview' || action.action === 'test') await limit('lookup', id);
    return broadcasts(id, workspace, action);
  });
}
