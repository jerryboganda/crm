import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { exportSales } from '../../../../src/workspace';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    const csv = await exportSales(actor.id, workspace);
    return new Response(csv, {
      headers: {
        'cache-control': 'no-store',
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="settled-sales.csv"',
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
