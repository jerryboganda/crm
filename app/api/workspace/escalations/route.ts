import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { readEscalationAlerts } from '../../../../src/workspace';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () =>
    readEscalationAlerts((await requireUser(request)).id, request.headers.get('x-workspace') ?? ''),
  );
}
