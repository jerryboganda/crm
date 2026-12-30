import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { consoleLearning, consoleLearningAction } from '../../../../src/learning';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => consoleLearning(await here(request)));
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const operator = await here(request, true);
    const action = consoleLearningAction.parse(JSON.parse(await rawBody(request)));
    return consoleLearning(operator, action);
  });
}
