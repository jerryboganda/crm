import { requireUser } from '../../../../src/auth';
import { customerImportAction, importCustomers } from '../../../../src/customer-import';
import { jsonRoute, rawBody } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id: actor } = await requireUser(request);
    await limit('import', actor);
    // Quotes and line ends take more room in JSON than in the file.
    const command = customerImportAction.parse(JSON.parse(await rawBody(request, 400_000)));
    return importCustomers(actor, workspace, command);
  });
}
