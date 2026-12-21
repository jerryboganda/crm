import { requireUser } from '../../../src/auth';
import { origin } from '../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { savedReplies, savedReplyAction } from '../../../src/saved-replies';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () =>
    savedReplies((await requireUser(request)).id, request.headers.get('x-workspace') ?? ''),
  );
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const actor = await requireUser(request);
    const action = savedReplyAction.parse(JSON.parse(await rawBody(request)));
    return savedReplies(actor.id, request.headers.get('x-workspace') ?? '', action);
  });
}
