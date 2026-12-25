import { requireUser } from '../../../src/auth';
import { actComments, commentAction, commentFilters, listComments } from '../../../src/comments';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const search = new URL(request.url).searchParams;
    return listComments(
      (await requireUser(request)).id,
      workspace,
      commentFilters.parse(Object.fromEntries([...search].filter(([, value]) => value !== ''))),
    );
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    return actComments(actor, workspace, commentAction.parse(JSON.parse(await rawBody(request))));
  });
}
