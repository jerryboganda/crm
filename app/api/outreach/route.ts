import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { limit } from '../../../src/limits';
import { previewManual, previewMessage } from '../../../src/outreach-manual';
import {
  historyFilters,
  outreachHistory,
  outreachSettings,
  outreachSettingsAction,
} from '../../../src/outreach-settings';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const search = Object.fromEntries([...new URL(request.url).searchParams].filter(([, value]) => value));
    if (search.view) return outreachHistory(id, workspace, historyFilters.parse(search));
    return outreachSettings(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const body: unknown = JSON.parse(await rawBody(request));
    const manual = previewMessage.safeParse(body);
    const action = manual.success ? null : outreachSettingsAction.parse(body);
    if (!action || action.action === 'preview-workflow') await limit('lookup', id);
    return action ? outreachSettings(id, workspace, action) : previewManual(id, workspace, manual.data!);
  });
}
