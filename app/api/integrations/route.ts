import { requireUser } from '../../../src/auth';
import { origin } from '../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { integrationAction, integrations } from '../../../src/integrations';
import { limit } from '../../../src/limits';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () =>
    integrations((await requireUser(request)).id, request.headers.get('x-workspace') ?? ''),
  );
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const actor = await requireUser(request);
    await limit('connection', actor.id);
    const action = integrationAction.parse(JSON.parse(await rawBody(request)));
    return integrations(actor.id, request.headers.get('x-workspace') ?? '', action);
  });
}
