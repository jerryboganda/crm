import { actTranscript, transcriptAction } from '../../../src/ai/transcripts';
import { requireUser } from '../../../src/auth';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

/** Room for the longest transcript in Arabic, which takes two bytes a letter. */
const maximum = 65_536;

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actTranscript(id, workspace, transcriptAction.parse(JSON.parse(await rawBody(request, maximum))));
  });
}
