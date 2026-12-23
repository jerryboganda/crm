import { calibrationAction, calibrations } from '../../../src/ai/calibration';
import { aiAction, aiSettings } from '../../../src/ai/settings';
import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const accuracy = new URL(request.url).searchParams.get('view') === 'accuracy';
    return accuracy ? calibrations(id, workspace) : aiSettings(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const body: unknown = JSON.parse(await rawBody(request));
    if (calibrationAction.safeParse(body).success) return calibrations(id, workspace, true);
    return aiSettings(id, workspace, aiAction.parse(body));
  });
}
