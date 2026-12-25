import { requireUser } from '../../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../../src/http';
import { actMatch, compareContacts, mergeAction, readMatches } from '../../../../../src/merges';
import { requested } from '../../../../../src/places';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

/** The profiles that may be the same person, or two of them side by side when `with` names the other. */
export function GET(request: Request, { params }: Context) {
  return jsonRoute(async (): Promise<unknown> => {
    const { workspace } = await requested(request);
    const { id: actor } = await requireUser(request);
    const other = new URL(request.url).searchParams.get('with');
    const { id } = await params;
    return other ? compareContacts(actor, workspace, id, other) : readMatches(actor, workspace, id);
  });
}

export function POST(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    const action = mergeAction.parse(JSON.parse(await rawBody(request)));
    return actMatch(actor, workspace, (await params).id, action);
  });
}
