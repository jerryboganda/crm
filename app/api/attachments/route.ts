import { requireUser } from '../../../src/auth';
import { listAttachments, uploadAttachment } from '../../../src/attachments';
import { jsonRoute } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return listAttachments(
      (await requireUser(request)).id,
      workspace,
      new URL(request.url).searchParams.get('conversation') ?? '',
    );
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    return uploadAttachment(
      request,
      (await requireUser(request)).id,
      workspace,
      request.headers.get('x-conversation') ?? '',
    );
  });
}
