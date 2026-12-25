import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';
import { operatorPages, pagesAction } from '../../../../src/service-pages';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => operatorPages(await here(request)));
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request, true);
    const action = pagesAction.parse(JSON.parse(await rawBody(request, 96 * 1024)));
    await limit('recovery', operator.id);
    return operatorPages(operator, action);
  });
}
