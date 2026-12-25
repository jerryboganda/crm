import { jsonRoute } from '../../../../src/http';
import { limitWebhook } from '../../../../src/limits';
import { leave } from '../../../../src/unsubscribe';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ token: string }> };

/** Mail scanners open every link, so opening this one only shows the page with the button. */
export async function GET(_request: Request, { params }: Context) {
  const { token } = await params;
  return new Response(null, {
    status: 303,
    headers: { location: `/unsubscribe/${encodeURIComponent(token)}`, 'cache-control': 'no-store' },
  });
}

/** Mail programs post here without a session, so the link itself is the proof (RFC 8058). */
export function POST(request: Request, { params }: Context) {
  return jsonRoute(async () => {
    await limitWebhook('unsubscribe', request);
    return leave((await params).token);
  });
}
