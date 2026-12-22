import { z } from 'zod';
import { requireUser } from '../../../../../src/auth';
import { jsonRoute, rawBody, uuid } from '../../../../../src/http';
import { leave, present } from '../../../../../src/live';
import { requested } from '../../../../../src/places';

export const dynamic = 'force-dynamic';

const change = z.union([z.object({ replying: z.boolean() }), z.object({ left: z.literal(true) })]);
type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return present((await requireUser(request)).id, workspace, uuid.parse((await params).id), null);
  });
}

export function POST(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = (await requireUser(request)).id;
    const conversation = uuid.parse((await params).id);
    const body = change.parse(JSON.parse(await rawBody(request)));
    return 'left' in body
      ? leave(actor, workspace, conversation)
      : present(actor, workspace, conversation, body.replying);
  });
}
