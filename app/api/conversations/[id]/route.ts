import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { readConversation } from '../../../../src/records';

export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () =>
    readConversation(
      (await requireUser(request)).id,
      request.headers.get('x-workspace') ?? '',
      (await params).id,
      new URL(request.url).searchParams.get('before') ?? undefined,
    ),
  );
}
