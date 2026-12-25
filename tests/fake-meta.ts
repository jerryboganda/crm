import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type MetaPage = { id: string; name: string; instagram?: { id: string; username: string } };

/** The parts of Meta's API behind a sign-in for Pages. `people` holds each person's Pages by the code they come back with. */
export async function fakeMeta(port = 0) {
  const people = new Map<string, { id: string; pages: MetaPage[] }>();
  const subscribed: { page: string; fields: string[]; token: string }[] = [];
  const asked: string[] = [];
  let refusesReferrals = false;
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    const url = new URL(request.url!, 'http://local');
    asked.push(url.pathname);
    const say = (status: number, value: unknown) =>
      void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const no = () => say(400, { error: { code: 100 } });
    if (url.pathname === '/oauth/access_token') {
      const code = url.searchParams.get('code') ?? '';
      const right = url.searchParams.get('client_secret') === 'local-only-app-secret';
      return right && people.has(code) ? say(200, { access_token: `person-${code}` }) : no();
    }
    const token = (request.headers.authorization ?? '').replace('Bearer ', '');
    const person = people.get(token.replace(/^person-/, ''));
    if (url.pathname === '/me') return person ? say(200, { id: person.id }) : no();
    if (url.pathname === '/me/accounts')
      return person
        ? say(200, {
            data: person.pages.map(({ id, name, instagram }) => ({
              ...{ id, name, access_token: `short-key-of-${id}` },
              ...(instagram && { instagram_business_account: instagram }),
            })),
          })
        : no();
    const page = /^\/(\d+)\/subscribed_apps$/.exec(url.pathname)?.[1];
    if (page && request.method === 'POST') {
      if (refusesReferrals) return no();
      const fields = new URLSearchParams(body).get('subscribed_fields')!.split(',');
      subscribed.push({ page, fields, token });
      return say(200, { success: true });
    }
    return no();
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    people,
    subscribed,
    asked,
    refuseReferrals: (refuses: boolean) => void (refusesReferrals = refuses),
    close: () =>
      new Promise<unknown>((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
