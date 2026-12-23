import { readClient } from '../../../../src/client-api';
import { jsonRoute } from '../../../../src/http';

export const dynamic = 'force-dynamic';

export function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  return jsonRoute(async () => readClient(request, (await context.params).name));
}
