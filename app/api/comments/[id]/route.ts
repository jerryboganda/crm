import { requireUser } from '../../../../src/auth';
import { readComments } from '../../../../src/comments';
import { jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return readComments((await requireUser(request)).id, workspace, (await params).id);
  });
}
