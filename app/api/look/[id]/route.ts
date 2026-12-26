import { jsonRoute } from '../../../../src/http';
import { readPlatformPicture } from '../../../../src/platform-look-edit';

export const dynamic = 'force-dynamic';

export function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => readPlatformPicture((await params).id));
}
