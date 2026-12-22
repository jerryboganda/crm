import { requireUser } from '../../../../src/auth';
import { origin } from '../../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { changeContact, contactChange, readContact } from '../../../../src/records';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context) {
  return jsonRoute(async () =>
    readContact((await requireUser(request)).id, request.headers.get('x-workspace') ?? '', (await params).id),
  );
}

export function POST(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const { id: actor } = await requireUser(request);
    const change = contactChange.parse(JSON.parse(await rawBody(request)));
    return changeContact(actor, request.headers.get('x-workspace') ?? '', (await params).id, change);
  });
}
