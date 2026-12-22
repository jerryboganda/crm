import { z } from 'zod';
import { jsonRoute, rawBody } from '../../../../src/http';
import { clientAddress, limit } from '../../../../src/limits';
import { requested } from '../../../../src/places';
import { cancelReset } from '../../../../src/recovery';

export const dynamic = 'force-dynamic';

const proof = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) });

/** Open to anyone with the emailed link, because the person may be signed out on the device they read it on. */
export function POST(request: Request) {
  return jsonRoute(async () => {
    await requested(request, true);
    await limit('recovery', clientAddress(request.headers));
    await cancelReset(proof.parse(JSON.parse(await rawBody(request))));
    return { kept: true };
  });
}
