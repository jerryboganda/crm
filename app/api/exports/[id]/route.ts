import { requireUser } from '../../../../src/auth';
import { openExport } from '../../../../src/exports';
import { jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

/** A POST, because each download is written down and a link followed by a preview would write one too. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    const { bytes, name, type } = await openExport(actor.id, workspace, (await params).id);
    return new Response(new Uint8Array(bytes), {
      headers: {
        'cache-control': 'no-store',
        'content-type': type,
        'content-disposition': `attachment; filename="${name}"`,
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
