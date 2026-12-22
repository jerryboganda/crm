import { requireUser } from '../../../../src/auth';
import { billingAction, readBilling, updateBilling } from '../../../../src/billing';
import { origin, scoped } from '../../../../src/db';
import { ClientError, jsonRoute, rawBody, uuid } from '../../../../src/http';
import { membership } from '../../../../src/access';

export const dynamic = 'force-dynamic';

async function handle(request: Request, write: boolean) {
  if (write && request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
  const actor = await requireUser(request);
  const workspace = uuid.parse(request.headers.get('x-workspace'));
  const action = write ? billingAction.parse(JSON.parse(await rawBody(request))) : null;
  return scoped(
    actor.id,
    workspace,
    async (tx) => {
      if ((await membership(tx, workspace, actor.id)).role !== 'owner') throw new ClientError(403, 'denied');
      return action ? updateBilling(tx, workspace, actor.id, action) : readBilling(tx, workspace);
    },
    action ? 'billing.change' : 'billing.view',
  );
}

export function GET(request: Request) {
  return jsonRoute(() => handle(request, false));
}

export function POST(request: Request) {
  return jsonRoute(() => handle(request, true));
}
