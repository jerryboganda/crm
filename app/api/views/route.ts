import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { actViews, readViews, viewAction, viewFilters } from '../../../src/view-history';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const filters = viewFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return readViews(id, workspace, filters);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actViews(id, workspace, viewAction.parse(JSON.parse(await rawBody(request))));
  });
}
