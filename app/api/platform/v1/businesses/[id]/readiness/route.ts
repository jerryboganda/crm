import { serve } from '../../../../../../../src/platform/management/api';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve('get_readiness', request, await context.params);
}
