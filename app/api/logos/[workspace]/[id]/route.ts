import { readLogo } from '../../../../../src/branding';
import { jsonRoute } from '../../../../../src/http';

export const dynamic = 'force-dynamic';

export function GET(_: Request, { params }: { params: Promise<{ workspace: string; id: string }> }) {
  return jsonRoute(async () => {
    const { workspace, id } = await params;
    return readLogo(workspace, id);
  });
}
