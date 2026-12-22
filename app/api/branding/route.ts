import { requireUser } from '../../../src/auth';
import { branding, brandingAction } from '../../../src/branding';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return branding((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return branding(id, workspace, brandingAction.parse(JSON.parse(await rawBody(request))));
  });
}
