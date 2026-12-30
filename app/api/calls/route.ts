import { requireUser } from '../../../src/auth';
import { actCall, callAction, readCalls } from '../../../src/calls';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return readCalls(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    await limit('calls', actor.id);
    return actCall(actor.id, workspace, callAction.parse(JSON.parse(await rawBody(request))));
  });
}
