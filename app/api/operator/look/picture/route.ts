import { ClientError, jsonRoute } from '../../../../../src/http';
import { requireOperator } from '../../../../../src/operators';
import { requested } from '../../../../../src/places';
import { savePlatformPicture } from '../../../../../src/platform-look-edit';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    if ((await requested(request, true)).brand) throw new ClientError(404, 'missing');
    const operator = await requireOperator(request);
    return savePlatformPicture(request, operator, new URL(request.url).searchParams.get('square'));
  });
}
