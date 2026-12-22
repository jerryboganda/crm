import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { readConversation } from '../../../../src/records';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return readConversation(
      (await requireUser(request)).id,
      workspace,
      (await params).id,
      new URL(request.url).searchParams.get('before') ?? undefined,
    );
  });
}
