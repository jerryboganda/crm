import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { uploadImage } from '../../../../src/library';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    return uploadImage(request, (await requireUser(request)).id, workspace);
  });
}
