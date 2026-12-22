import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';
import { replaceAuthenticator, replacement } from '../../../../src/recovery';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    await requested(request, true);
    await requireUser(request);
    return replaceAuthenticator(request, replacement.parse(JSON.parse(await rawBody(request))));
  });
}
