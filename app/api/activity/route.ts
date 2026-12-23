import { activityFilters, readActivity } from '../../../src/activity';
import { requireUser } from '../../../src/auth';
import { jsonRoute } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const filters = activityFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return readActivity(id, workspace, filters);
  });
}
