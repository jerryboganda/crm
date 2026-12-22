import { receiveChatwoot } from '../../../../../src/chatwoot-webhook';
import { jsonRoute } from '../../../../../src/http';

export const dynamic = 'force-dynamic';

export function POST(request: Request, context: { params: Promise<{ workspace: string }> }) {
  return jsonRoute(async () => receiveChatwoot((await context.params).workspace, request));
}
