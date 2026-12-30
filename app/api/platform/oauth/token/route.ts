import { oauthRoute } from '../../../../../src/platform/management/oauth-http';
import { tokenEndpoint } from '../../../../../src/platform/management/oauth';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return oauthRoute(request, tokenEndpoint);
}
