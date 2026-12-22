import { requireUser } from '../../../src/auth';
import { consentRecord, conversationConsent } from '../../../src/consent';
import { jsonRoute, rawBody, uuid } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

async function handle(request: Request, write: boolean) {
  const { workspace } = await requested(request, write);
  uuid.parse(workspace);
  const actor = await requireUser(request);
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
