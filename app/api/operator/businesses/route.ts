import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';
import { actBusinesses, businessAction, readBusinesses } from '../../../../src/platform/businesses';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request);
    return readBusinesses(operator.id, new URL(request.url).searchParams.get('find')?.slice(0, 140));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request, true);
    const action = businessAction.parse(JSON.parse(await rawBody(request)));
    await limit('recovery', operator.id);
    return actBusinesses(operator.id, action);
  });
}
