import { z } from 'zod';
import { attachImage } from '../../../../src/attachments';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody, uuid } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

const wanted = z.object({ conversation: uuid, image: uuid });

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const { conversation, image } = wanted.parse(JSON.parse(await rawBody(request)));
    return attachImage(id, workspace, conversation, image);
  });
}
