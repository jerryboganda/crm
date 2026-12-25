import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';
import { sharingQuestion, wouldGet } from '../../../../src/sharing';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id: actor } = await requireUser(request);
    return wouldGet(
      actor,
      workspace,
      sharingQuestion.parse(Object.fromEntries(new URL(request.url).searchParams)),
    );
  });
}
