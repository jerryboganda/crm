import { serve } from '../../../../../../src/platform/management/api';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return serve('preview_quote', request);
}
