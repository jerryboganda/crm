import { serve } from '../../../../../src/platform/management/api';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return serve('list_audit_events', request);
}
