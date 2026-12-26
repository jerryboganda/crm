import { requireUser } from '../../../src/auth';
import {
  actConversions,
  conversionAction,
  conversionFilters,
  readConversions,
} from '../../../src/conversions';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const { searchParams } = new URL(request.url);
    return readConversions(id, workspace, conversionFilters.parse(Object.fromEntries(searchParams)));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const user = await requireUser(request);
    return actConversions(user, workspace, conversionAction.parse(JSON.parse(await rawBody(request))));
  });
}
