import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { readOwnerRequests } from '../../../src/order-owner';
import { requested } from '../../../src/places';
import { readRepairs } from '../../../src/repair';
import { actSales, readSales, readSalesFilters, salesAction } from '../../../src/sales';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = new URL(request.url).searchParams;
    if (search.get('view') === 'repairs') return readRepairs(id, workspace);
    if (search.get('view') === 'owners') return readOwnerRequests(id, workspace);
    return readSales(id, workspace, readSalesFilters(search));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actSales(id, workspace, salesAction.parse(JSON.parse(await rawBody(request))));
  });
}
