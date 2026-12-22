import { requireUser } from '../../../src/auth';
import { jsonRoute } from '../../../src/http';
import { contactFilters, listContacts } from '../../../src/records';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const search = [...new URL(request.url).searchParams].filter(([, value]) => value !== '');
    return listContacts(
      (await requireUser(request)).id,
      request.headers.get('x-workspace') ?? '',
      contactFilters.parse(Object.fromEntries(search)),
    );
  });
}
