import { z } from 'zod';
import { checkoutRef } from '../../../src/connector';
import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { clientAddress, limit } from '../../../src/limits';
import { startPayment } from '../../../src/pay';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

const start = z.object({ ref: checkoutRef, query: z.string().max(4000).optional() }).strict();

/** Open to whoever holds the link, because a customer has no account here. It gives out one address and no details. */
export function POST(request: Request) {
  return jsonRoute(async () => {
    await requested(request, true);
    await limit('pay', clientAddress(request.headers));
    const { ref, query } = start.parse(JSON.parse(await rawBody(request)));
    const address = await startPayment(ref, query);
    if (!address) throw new ClientError(409, 'closed');
    return { address };
  });
}
