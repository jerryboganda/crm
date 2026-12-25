import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';
import { productAttributeAction, productAttributes } from '../../../src/product-attributes';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return productAttributes((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    const action = productAttributeAction.parse(JSON.parse(await rawBody(request, 65_536)));
    return productAttributes(actor, workspace, action);
  });
}
