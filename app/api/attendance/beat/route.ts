import { beat, signOfLife } from '../../../../src/attendance';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

/** An open screen reports about once a minute that it is there, and whether somebody used it. */
export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return beat(id, workspace, signOfLife.parse(JSON.parse(await rawBody(request))));
  });
}
