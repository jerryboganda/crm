import { agentProfile, profileAction } from '../../../../src/ai/profile';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return agentProfile((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return agentProfile(id, workspace, profileAction.parse(JSON.parse(await rawBody(request))));
  });
}
