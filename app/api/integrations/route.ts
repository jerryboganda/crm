import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { integrationAction, integrations } from '../../../src/integrations';
import { limit } from '../../../src/limits';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return integrations((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    await limit('connection', actor.id);
    const action = integrationAction.parse(JSON.parse(await rawBody(request)));
    return integrations(actor.id, workspace, action);
  });
}
