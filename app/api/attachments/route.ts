import { requireUser } from '../../../src/auth';
import { listAttachments, uploadAttachment } from '../../../src/attachments';
import { origin } from '../../../src/db';
import { ClientError, jsonRoute } from '../../../src/http';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () =>
    listAttachments(
      (await requireUser(request)).id,
      request.headers.get('x-workspace') ?? '',
      new URL(request.url).searchParams.get('conversation') ?? '',
    ),
  );
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    return uploadAttachment(
      request,
      (await requireUser(request)).id,
      request.headers.get('x-workspace') ?? '',
      request.headers.get('x-conversation') ?? '',
    );
  });
}
