import { requireUser } from '../../../src/auth';
import { consentRecord, conversationConsent } from '../../../src/consent';
import { origin } from '../../../src/db';
import { ClientError, jsonRoute, rawBody, uuid } from '../../../src/http';

export const dynamic = 'force-dynamic';

async function handle(request: Request, write: boolean) {
  if (write && request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
  const actor = await requireUser(request);
  const workspace = uuid.parse(request.headers.get('x-workspace'));
  const conversation = uuid.parse(new URL(request.url).searchParams.get('conversation'));
  const update = write ? consentRecord.parse(JSON.parse(await rawBody(request))) : undefined;
  return conversationConsent(actor.id, workspace, conversation, update);
}

export function GET(request: Request) {
  return jsonRoute(() => handle(request, false));
}

export function POST(request: Request) {
  return jsonRoute(() => handle(request, true));
}
