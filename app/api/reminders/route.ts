import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { requested } from '../../../src/places';
import { reminderAction, reminderSettings } from '../../../src/reminder-settings';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    return reminderSettings(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const action = reminderAction.parse(JSON.parse(await rawBody(request)));
    if (action.action === 'preview') await limit('lookup', id);
    return reminderSettings(id, workspace, action);
  });
}
