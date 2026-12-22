import { requireUser } from '../../../src/auth';
import { origin } from '../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { actions, actWorkspace, readWorkspace } from '../../../src/workspace';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const person = await requireUser(request);
    return readWorkspace(person.id, request.headers.get('x-workspace') ?? '', {
      order: new URL(request.url).searchParams.get('order') ?? undefined,
      verifiedEmail: person.emailVerified ? person.email : undefined,
    });
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const member = await requireUser(request);
    return actWorkspace(
      member,
      request.headers.get('x-workspace') ?? '',
      actions.parse(JSON.parse(await rawBody(request))),
    );
  });
}
