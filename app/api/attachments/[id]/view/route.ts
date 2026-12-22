import { requireUser } from '../../../../../src/auth';
import { viewAttachment } from '../../../../../src/attachments';
import { jsonRoute } from '../../../../../src/http';
import { requested } from '../../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const actor = (await requireUser(request)).id;
    return viewAttachment(actor, workspace, (await params).id, request.headers.get('range'));
  });
}
