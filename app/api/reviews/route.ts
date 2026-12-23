import { actReview, readReviews, reviewAction, reviewFilters } from '../../../src/ai/reviews';
import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = Object.fromEntries([...new URL(request.url).searchParams].filter(([, value]) => value));
    return readReviews(id, workspace, reviewFilters.parse(search));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actReview(id, workspace, reviewAction.parse(JSON.parse(await rawBody(request))));
  });
}
