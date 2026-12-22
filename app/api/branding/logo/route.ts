import { requireUser } from '../../../../src/auth';
import { uploadLogo } from '../../../../src/branding';
import { jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    return uploadLogo(request, (await requireUser(request)).id, workspace);
  });
}
