import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { changeContact, contactChange, readContact } from '../../../../src/records';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return readContact((await requireUser(request)).id, workspace, (await params).id);
  });
}

export function POST(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    const change = contactChange.parse(JSON.parse(await rawBody(request)));
    return changeContact(actor, workspace, (await params).id, change);
  });
}
