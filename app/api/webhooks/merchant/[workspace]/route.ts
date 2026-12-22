import { jsonRoute, rawBody } from '../../../../../src/http';
import { limitWebhook } from '../../../../../src/limits';
import { receiveMerchant } from '../../../../../src/merchant';

export const dynamic = 'force-dynamic';

export function POST(request: Request, context: { params: Promise<{ workspace: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await context.params;
    await limitWebhook(workspace, request);
    return receiveMerchant(
      workspace,
      request.headers.get('x-event-time') ?? '',
      request.headers.get('x-event-signature') ?? '',
      await rawBody(request),
    );
  });
}
