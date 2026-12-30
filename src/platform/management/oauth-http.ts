import { ClientError, rawBody } from '../../http.ts';
import { sharedHostOnly } from './api.ts';
import { OAuthError } from './oauth.ts';

const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', pragma: 'no-cache', ...headers } });

/** A token or revocation request: a form in, JSON out, errors as RFC 6749 names them. */
export async function oauthRoute(
  request: Request,
  handle: (headers: Headers, form: URLSearchParams) => Promise<object>,
) {
  if (!(await sharedHostOnly(request))) return new Response(null, { status: 404 });
  try {
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
      throw new OAuthError('invalid_request');
    const form = new URLSearchParams(await rawBody(request, 8192));
    return answer(await handle(request.headers, form));
  } catch (error) {
    if (error instanceof OAuthError)
      return answer(
        { error: error.error },
        error.status,
        error.status === 401 ? { 'www-authenticate': 'Basic realm="platform"' } : {},
      );
    if (error instanceof ClientError) return answer({ error: 'invalid_request' }, error.status);
    console.error('A token request failed', error instanceof Error ? error.name : 'unknown');
    return answer({ error: 'server_error' }, 500);
  }
}
