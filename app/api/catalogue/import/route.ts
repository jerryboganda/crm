import { requireUser } from '../../../../src/auth';
import { catalogueImportAction, importCatalogue } from '../../../../src/catalogue-import';
import { origin } from '../../../../src/db';
import { ClientError, jsonRoute, rawBody } from '../../../../src/http';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    if (request.headers.get('origin') !== origin) throw new ClientError(403, 'denied');
    const actor = await requireUser(request);
    const command = catalogueImportAction.parse(JSON.parse(await rawBody(request)));
    const result = await importCatalogue(actor.id, request.headers.get('x-workspace') ?? '', command);
    return Response.json(result, {
      status: command.action === 'commit' && result.status === 'invalid' ? 422 : 200,
      headers: { 'cache-control': 'no-store' },
    });
  });
}
