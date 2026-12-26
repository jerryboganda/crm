import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { quality, qualityAction } from '../../../src/quality';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return quality((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    return quality(actor.id, workspace, qualityAction.parse(JSON.parse(await rawBody(request, 131_072))));
  });
}
