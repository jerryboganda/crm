import { receiveChatwoot } from '../../../../src/chatwoot-webhook';
import { jsonRoute } from '../../../../src/http';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return jsonRoute(() => receiveChatwoot(request));
}
