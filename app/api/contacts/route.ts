import { requireUser } from '../../../src/auth';
import { jsonRoute } from '../../../src/http';
import { contactFilters, listContacts } from '../../../src/records';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const search = [...new URL(request.url).searchParams].filter(([, value]) => value !== '');
    return listContacts(
      (await requireUser(request)).id,
      workspace,
      contactFilters.parse(Object.fromEntries(search)),
    );
  });
}
