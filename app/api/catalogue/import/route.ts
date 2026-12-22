import { requireUser } from '../../../../src/auth';
import { catalogueImportAction, importCatalogue } from '../../../../src/catalogue-import';
import { jsonRoute, rawBody } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const actor = await requireUser(request);
    await limit('import', actor.id);
    const command = catalogueImportAction.parse(JSON.parse(await rawBody(request)));
    const result = await importCatalogue(actor.id, workspace, command);
    return Response.json(result, {
      status: command.action === 'commit' && result.status === 'invalid' ? 422 : 200,
      headers: { 'cache-control': 'no-store' },
    });
  });
}
