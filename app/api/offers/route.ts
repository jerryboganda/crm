import { requireUser } from '../../../src/auth';
import { jsonRoute } from '../../../src/http';
import { listOffers } from '../../../src/offers';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = new URL(request.url).searchParams;
    return listOffers(id, workspace, {
      conversation: search.get('conversation') ?? '',
      account: search.get('account') || null,
    });
  });
}
