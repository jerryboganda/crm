import { receiveBilling } from '../../../../src/billing';
import { jsonRoute, rawBody } from '../../../../src/http';
import { limitWebhook } from '../../../../src/limits';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    await limitWebhook('billing', request);
    // An invoice with many lines is far larger than anything a browser sends here.
    return receiveBilling(await rawBody(request, 1_048_576), request.headers.get('stripe-signature') ?? '');
  });
}
