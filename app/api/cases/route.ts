import { requireUser } from '../../../src/auth';
import { actCase, caseAction, caseFilters, readCases } from '../../../src/cases';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const filters = caseFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return readCases(id, workspace, filters);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actCase(id, workspace, caseAction.parse(JSON.parse(await rawBody(request))));
  });
}
