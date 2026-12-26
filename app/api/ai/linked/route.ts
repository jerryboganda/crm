import { featureAction, featureSettings } from '../../../../src/ai/feature-settings';
import { linkedAccounts, linkedAction, overview } from '../../../../src/ai/linked/accounts';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return overview(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const body: unknown = JSON.parse(await rawBody(request));
    if (featureAction.safeParse(body).success) {
      await featureSettings(id, workspace, featureAction.parse(body));
      return overview(id, workspace);
    }
    return linkedAccounts(id, workspace, linkedAction.parse(body));
  });
}
