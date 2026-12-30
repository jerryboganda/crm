import { requireUser } from '../../../src/auth';
import { channelAction, channelSettings } from '../../../src/channel-settings';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { placeOf, requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return channelSettings(id, workspace, undefined, (await placeOf(request.headers)).origin);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    await limit('connection', actor.id);
    const action = channelAction.parse(JSON.parse(await rawBody(request)));
    return channelSettings(actor.id, workspace, action, (await placeOf(request.headers)).origin);
  });
}
