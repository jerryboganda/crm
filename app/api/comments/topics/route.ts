import { requireUser } from '../../../../src/auth';
import { commentSettings, topicAction } from '../../../../src/comment-answers';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return commentSettings((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    return commentSettings(actor, workspace, topicAction.parse(JSON.parse(await rawBody(request))));
  });
}
