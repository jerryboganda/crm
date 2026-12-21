import { requireUser } from '../../../../src/auth';
import { origin } from '../../../../src/db';
import { ClientError, jsonRoute } from '../../../../src/http';
import { exportSales } from '../../../../src/workspace';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const actor = await requireUser(request);
    const csv = await exportSales(actor.id, request.headers.get('x-workspace') ?? '');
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
