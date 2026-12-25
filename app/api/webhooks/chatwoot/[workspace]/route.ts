import { receiveChatwoot } from '../../../../../src/chatwoot-webhook';
import { jsonRoute } from '../../../../../src/http';
import { limitWebhook } from '../../../../../src/limits';

export const dynamic = 'force-dynamic';

export function POST(request: Request, context: { params: Promise<{ workspace: string }> }) {
  const began = performance.now();
  return jsonRoute(async () => {
    const { workspace } = await context.params;
    await limitWebhook(workspace, request);
    return receiveChatwoot(workspace, request, began);
  });
}
