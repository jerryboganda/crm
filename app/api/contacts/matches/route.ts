import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { listMatches } from '../../../../src/merges';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return listMatches((await requireUser(request)).id, workspace);
  });
}
