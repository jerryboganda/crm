import { z } from 'zod';
import { requireUser } from '../../../../src/auth';
import { downloadAttachment, grantDownload } from '../../../../src/attachments';
import { origin } from '../../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../../src/http';

export const dynamic = 'force-dynamic';
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('grant') }),
  z.object({ action: z.literal('download'), token: z.string().max(100) }),
]);

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const actor = (await requireUser(request)).id;
    const workspace = request.headers.get('x-workspace') ?? '';
    const { id } = await params;
    const task = action.parse(JSON.parse(await rawBody(request)));
    return task.action === 'grant'
      ? grantDownload(actor, workspace, id)
      : downloadAttachment(actor, workspace, id, task.token);
  });
}
