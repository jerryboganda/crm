import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { savedReplies, savedReplyAction } from '../../../src/saved-replies';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return savedReplies((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    const action = savedReplyAction.parse(JSON.parse(await rawBody(request)));
    return savedReplies(actor.id, workspace, action);
  });
}
