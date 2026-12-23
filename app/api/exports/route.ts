import { requireUser } from '../../../src/auth';
import { actExports, exportAction, readExports } from '../../../src/exports';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return readExports(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actExports(id, workspace, exportAction.parse(JSON.parse(await rawBody(request))));
  });
}
