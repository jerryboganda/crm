import { z } from 'zod';
import { requireUser } from '../../../../src/auth';
import { downloadAttachment, grantDownload } from '../../../../src/attachments';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('grant') }),
  z.object({ action: z.literal('download'), token: z.string().max(100) }),
]);

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = (await requireUser(request)).id;
    const { id } = await params;
    const task = action.parse(JSON.parse(await rawBody(request)));
    return task.action === 'grant'
      ? grantDownload(actor, workspace, id)
      : downloadAttachment(actor, workspace, id, task.token);
  });
}
