import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { recordSeen, seenReport } from '../../../../src/live';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const { messages } = seenReport.parse(JSON.parse(await rawBody(request)));
    return recordSeen(id, workspace, messages);
  });
}
