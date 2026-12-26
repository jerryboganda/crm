import { agentTests, testAction } from '../../../../src/ai/agent-tests';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return agentTests(id, workspace, undefined, new URL(request.url).searchParams.get('run') ?? undefined);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return agentTests(id, workspace, testAction.parse(JSON.parse(await rawBody(request))));
  });
}
