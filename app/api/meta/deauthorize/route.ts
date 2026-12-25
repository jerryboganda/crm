import { jsonRoute } from '../../../../src/http';
import { limitWebhook } from '../../../../src/limits';
import { takeMetaRequest } from '../../../../src/meta-access';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    await limitWebhook('meta', request);
    return takeMetaRequest('permission', request);
  });
}
