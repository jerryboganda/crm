import { jsonRoute } from '../../../../src/http';
import { limitWebhook } from '../../../../src/limits';
import { confirmMeta, receiveMeta } from '../../../../src/meta-events';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    await limitWebhook('meta', request);
    return confirmMeta(new URL(request.url).searchParams);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    await limitWebhook('meta', request);
    return receiveMeta(request);
  });
}
