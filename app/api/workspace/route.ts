import { requireUser } from '../../../src/auth';
import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { actions, actWorkspace, readWorkspace } from '../../../src/workspace';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace, brand } = await requested(request);
    const person = await requireUser(request);
    return readWorkspace(person.id, workspace, {
      order: new URL(request.url).searchParams.get('order') ?? undefined,
      verifiedEmail: person.emailVerified ? person.email : undefined,
      only: brand?.id,
      enrolled: person.mfaEnrolled,
      signIn: person.signIn,
    });
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace, brand } = await requested(request, true);
    const member = await requireUser(request);
    const action = actions.parse(JSON.parse(await rawBody(request)));
    if (brand && action.action === 'create') throw new ClientError(403, 'denied');
    return actWorkspace(member, workspace, action);
  });
}
