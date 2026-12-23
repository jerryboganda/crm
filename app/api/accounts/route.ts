import { accountAction, actAccount } from '../../../src/accounts';
import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actAccount(id, workspace, accountAction.parse(JSON.parse(await rawBody(request))));
  });
}
