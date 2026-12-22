import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

type Row = Record<string, any> & { id: number };
export type Fault = 'refuse' | 'lose-answer';

/** Follows the create and list behaviour of the pinned Chatwoot v4.21.0 source, including what it does not deduplicate. */
export async function fakeChatwoot(platformToken: string) {
  const accounts: Row[] = [];
  const users: Row[] = [];
  const items: Record<'teams' | 'inboxes' | 'webhooks', Row[]> = { teams: [], inboxes: [], webhooks: [] };
  const requests: { call: string; token: string }[] = [];
  let nextId = 100;
  let fault: { at: number; kind: Fault } | undefined;

  const body = async (request: IncomingMessage) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    return text ? JSON.parse(text) : {};
  };
  function answer(method: string, path: string, token: string, input: any): [number, unknown] {
    const platform = /^\/platform\/api\/v1\/(accounts|users)(?:\/(\d+)\/account_users)?$/.exec(path);
    if (platform) {
      if (token !== platformToken) return [401, { error: 'Invalid access_token' }];
      if (platform[2]) {
        const user = users.find(({ id }) => id === input.user_id)!;
        user.accounts.add(Number(platform[2]));
        return [200, { account_id: Number(platform[2]), user_id: user.id }];
      }
      if (platform[1] === 'accounts') {
        if (method === 'GET') return [200, accounts];
        accounts.push({ ...input, id: nextId++ });
        return [200, accounts.at(-1)];
      }
      let user = users.find(({ email }) => email === input.email);
      if (!user) {
        user = {
          id: nextId++,
          email: input.email,
          access_token: `user-token-${nextId}`,
          accounts: new Set(),
        };
        users.push(user);
      }
      return [200, { id: user.id, access_token: user.access_token }];
    }
    const scoped = /^\/api\/v1\/accounts\/(\d+)\/(teams|inboxes|webhooks)$/.exec(path);
    if (!scoped) return [404, {}];
    const account = Number(scoped[1]);
    if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
    const kind = scoped[2] as keyof typeof items;
    const mine = items[kind].filter(({ account_id }) => account_id === account);
    if (method === 'GET')
      return [
        200,
        { teams: mine, inboxes: { payload: mine }, webhooks: { payload: { webhooks: mine } } }[kind],
      ];
    const fields = { teams: input.team, inboxes: { name: input.name }, webhooks: input.webhook }[kind];
    if (kind !== 'inboxes' && mine.some(({ name, url }) => (url ?? name) === (fields.url ?? fields.name)))
      return [422, {}];
    const row: Row = {
      ...fields,
      id: nextId++,
      account_id: account,
      ...(kind === 'webhooks' ? { secret: `signing-secret-for-account-${account}` } : {}),
      ...(kind === 'inboxes' ? { inbox_identifier: `inbox-${nextId}` } : {}),
    };
    items[kind].push(row);
    return [200, kind === 'webhooks' ? { payload: { webhook: row } } : row];
  }

  const server = createServer(async (request, response) => {
    const token = (request.headers.authorization ?? '').replace('Bearer ', '');
    const input = await body(request);
    requests.push({ call: `${request.method} ${request.url}`, token });
    const failing = fault?.at === requests.length ? fault.kind : undefined;
    if (failing === 'refuse') return void response.writeHead(503).end();
    const [status, result] = answer(request.method!, request.url!, token, input);
    if (failing) return void response.destroy();
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(result));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    accounts,
    users,
    items,
    requests,
    failAt(at: number, kind: Fault) {
      requests.length = 0;
      fault = { at, kind };
    },
    recover: () => void (fault = undefined),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
