import { ClientError, jsonRoute, rawBody, uuid } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';
import {
  actOperatorAi,
  operatorAiAction,
  readAiConsole,
  readClientRouting,
} from '../../../../src/ai/platform/console';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request);
    const workspace = new URL(request.url).searchParams.get('workspace');
    if (workspace) {
      uuid.parse(workspace);
      return readClientRouting(operator.id, workspace);
    }
    return readAiConsole(operator.id);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request, true);
    const action = operatorAiAction.parse(JSON.parse(await rawBody(request)));
    await limit('recovery', operator.id);
    return actOperatorAi(operator.id, action);
  });
}
