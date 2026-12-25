import { requireUser } from '../../../src/auth';
import { actCosts, costAction, costFilters, readCosts, sheetBytes } from '../../../src/charges/costs';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const filters = costFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return readCosts(id, workspace, filters);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    // A sheet inside JSON can take twice its size, since every quote and line break is escaped.
    return actCosts(
      id,
      workspace,
      costAction.parse(JSON.parse(await rawBody(request, 2 * sheetBytes + 4096))),
    );
  });
}
