import { requireUser } from '../../../src/auth';
import { channelAction, channelSettings } from '../../../src/channel-settings';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    return channelSettings((await requireUser(request)).id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    await limit('connection', actor.id);
    const action = channelAction.parse(JSON.parse(await rawBody(request)));
    return channelSettings(actor.id, workspace, action);
  });
}
