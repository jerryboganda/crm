import { requireUser } from '../../../src/auth';
import { jsonRoute } from '../../../src/http';
import { inboxFilters, listInbox } from '../../../src/inbox';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () =>
    listInbox(
      (await requireUser(request)).id,
      request.headers.get('x-workspace') ?? '',
      inboxFilters(new URL(request.url).searchParams),
    ),
  );
}
