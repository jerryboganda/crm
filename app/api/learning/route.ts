import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { learn, learningAction, teamLearning } from '../../../src/learning';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return teamLearning((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    return learn(actor.id, workspace, learningAction.parse(JSON.parse(await rawBody(request))));
  });
}
