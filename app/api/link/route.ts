import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { clientAddress, limit } from '../../../src/limits';
import { claimLink, linkAction, readLink } from '../../../src/links';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

/** Reading is open to anyone who holds the link, because they may not have an account yet. */
export function POST(request: Request) {
  return jsonRoute(async () => {
    await requested(request, true);
    await limit('recovery', clientAddress(request.headers));
    const { action, token } = linkAction.parse(JSON.parse(await rawBody(request)));
    return action === 'read' ? readLink(token) : claimLink(await requireUser(request), token);
  });
}
