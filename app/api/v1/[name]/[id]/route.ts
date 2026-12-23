import { readClient, writeItem } from '../../../../../src/client-api';
import { ClientError, jsonRoute, rawBody } from '../../../../../src/http';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ name: string; id: string }> };

export function GET(request: Request, context: Context) {
  return jsonRoute(async () => {
    const { name, id } = await context.params;
    return readClient(request, name, id);
  });
}

export function PUT(request: Request, context: Context) {
  return jsonRoute(async () => {
    const { name, id } = await context.params;
    if (name !== 'catalogue') throw new ClientError(404, 'missing');
    return writeItem(request, id, await rawBody(request));
  });
}
