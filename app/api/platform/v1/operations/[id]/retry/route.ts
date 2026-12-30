import { serve } from '../../../../../../../src/platform/management/api';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve('retry_operation', request, await context.params);
}
