import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import {
  actTargets,
  readTargets,
  readTargetSettings,
  targetAction,
  targetFilters,
} from '../../../src/targets';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = new URL(request.url).searchParams;
    if (search.get('view') === 'settings') return readTargetSettings(id, workspace);
    return readTargets(id, workspace, targetFilters.parse(Object.fromEntries(search)));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actTargets(id, workspace, targetAction.parse(JSON.parse(await rawBody(request))));
  });
}
