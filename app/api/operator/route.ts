import { ClientError, jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { actConsole, consoleAction, readConsole, requireOperator } from '../../../src/operators';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

/** A client's own address shows nothing of the service behind it. */
async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => readConsole((await here(request)).id));
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request, true);
    const action = consoleAction.parse(JSON.parse(await rawBody(request)));
    await limit('recovery', operator.id);
    return actConsole(operator, action);
  });
}
