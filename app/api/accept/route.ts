import { z } from 'zod';
import { jsonRoute, rawBody } from '../../../src/http';
import { clientAddress, limit } from '../../../src/limits';
import { requested } from '../../../src/places';
import { accept, readAcceptance, tokenShape } from '../../../src/platform/management/delivery';

export const dynamic = 'force-dynamic';

// The link's secret travels in the body, so it never reaches an address bar's history on a server or a log.
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), token: tokenShape }).strict(),
  z
    .object({ action: z.literal('accept'), token: tokenShape, name: z.string().trim().min(2).max(120) })
    .strict(),
]);

export function POST(request: Request) {
  return jsonRoute(async () => {
    await requested(request, true);
    await limit('recovery', `accept:${clientAddress(request.headers)}`);
    const input = body.parse(JSON.parse(await rawBody(request)));
    return input.action === 'read' ? readAcceptance(input.token) : accept(input.token, input.name);
  });
}
