import { confirmHook, receiveWhatsapp } from '../../../../../../src/history';
import { ClientError, jsonRoute, uuid } from '../../../../../../src/http';
import { limitWebhook } from '../../../../../../src/limits';
import { uploadBytes } from '../../../../../../src/uploads';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ workspace: string; id: string }> };

async function named({ params }: Context) {
  const { workspace, id } = await params;
  if (!uuid.safeParse(workspace).success || !uuid.safeParse(id).success)
    throw new ClientError(401, 'unverified');
  return { workspace, id };
}

export function GET(request: Request, context: Context) {
  return jsonRoute(async () => {
    const { workspace, id } = await named(context);
    await limitWebhook(workspace, request);
    return confirmHook(workspace, id, new URL(request.url).searchParams);
  });
}

export function POST(request: Request, context: Context) {
  return jsonRoute(async () => {
    const { workspace, id } = await named(context);
    await limitWebhook(workspace, request);
    return receiveWhatsapp(workspace, id, request, await uploadBytes(request, 8 * 1024 * 1024, 'tooLarge'));
  });
}
