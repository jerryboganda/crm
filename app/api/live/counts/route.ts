import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { readCounts } from '../../../../src/inbox';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return readCounts((await requireUser(request)).id, workspace);
  });
}
