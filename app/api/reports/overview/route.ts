import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { overview, reportFilters } from '../../../../src/reporting';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const actor = await requireUser(request);
    return overview(
      actor.id,
      request.headers.get('x-workspace') ?? '',
      reportFilters(new URL(request.url).searchParams),
    );
  });
}
