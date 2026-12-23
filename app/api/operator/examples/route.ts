import { exampleLabels, labelAction } from '../../../../src/ai/calibration';
import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => exampleLabels((await here(request)).id));
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { id } = await here(request, true);
    return exampleLabels(id, labelAction.parse(JSON.parse(await rawBody(request))));
  });
}
