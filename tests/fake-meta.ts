import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One comment on a Page or an Instagram account, as Meta keeps it. */
export type FakeComment = {
  id: string;
  under: string;
  from: string;
  text: string;
  at: number;
  hidden: boolean;
  gone: boolean;
  privately: string[];
};
export type MetaPage = { id: string; name: string; instagram?: { id: string; username: string } };

/** What one advert did in one hour of its account, as Meta keeps it. */
export type FakeAdHour = {
  campaign: [id: string, name: string];
  set: [id: string, name: string];
  ad: [id: string, name: string];
  day: string;
  hour?: number;
  spend: number;
  conversations?: number;
  purchases?: number;
  value?: number;
  deleted?: boolean;
};
export type FakeAdAccount = {
  name: string;
  currency: string;
  timezone_name: string;
  token: string;
  hours: FakeAdHour[];
};

/** The parts of Meta's API behind a sign-in for Pages. `people` holds each person's Pages by the code they come back with. */
export async function fakeMeta(port = 0) {
  const people = new Map<string, { id: string; pages: MetaPage[] }>();
  const subscribed: { page: string; fields: string[]; token: string }[] = [];
  const asked: string[] = [];
  let refusesReferrals = false;
  let refusesComments = false;
  /** The code that every look at a post is refused with. */
  let looksRefused = 0;
  const comments = new Map<string, FakeComment>();
  const posts = new Map<string, object>();
  /** What the person allowed. Null when Meta does not say. */
  let granted: string[] | null = null;
  const refusals: { code: number; error_subcode?: number }[] = [];
  let hangsUp = 0;
  const calls: { method: string; path: string; body: Record<string, any>; token: string }[] = [];
  const byInstagram = (page: string) =>
    [...people.values()].flatMap(({ pages }) => pages).find(({ id }) => id === page)?.instagram?.id;
  /** What was told to a dataset, with the answer it got. `lost` arrived without an answer. */
  const events: { dataset: string; token: string; body: any; answer: 'taken' | 'refused' | 'lost' }[] = [];
  const eventFaults: ('lost' | 'closed' | { code: number })[] = [];
  const adAccounts = new Map<string, FakeAdAccount>();
  const adFaults: { code: number; error_subcode?: number }[] = [];
  const insightsAsked: { account: string; since: string; until: string; hourly: boolean }[] = [];
  /** More days than this in one question are too much for Meta. */
  let mostAdDays = 1000;
  /** The answers about ads wait for this, and with `endless` they lose the way to their next page. */
  let adGate = Promise.resolve();
  let endless = false;
  let next = 9_000_000_000_000 + Math.floor(Math.random() * 1e9);
  const plain = () => ({ hidden: false, gone: false, privately: [] as string[] });
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    const url = new URL(request.url!, 'http://local');
    asked.push(url.pathname);
    const say = (status: number, value: unknown) =>
      void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const no = () => say(400, { error: { code: 100 } });
    if (url.searchParams.get('grant_type') === 'fb_exchange_token') {
      const old = url.searchParams.get('fb_exchange_token')!;
      return people.has(old.replace(/^person-/, '')) ? say(200, { access_token: `lasting-${old}` }) : no();
    }
    if (url.pathname === '/oauth/access_token') {
      const code = url.searchParams.get('code') ?? '';
      const right = url.searchParams.get('client_secret') === 'local-only-app-secret';
      return right && people.has(code) ? say(200, { access_token: `person-${code}` }) : no();
    }
    const token = (request.headers.authorization ?? '').replace('Bearer ', '');
    const [, adAccount, insights] = /^\/act_(\d+)(\/insights)?$/.exec(url.pathname) ?? [];
    if (adAccount) {
      await adGate;
      const fault = adFaults.shift();
      if (fault) return say(400, { error: fault });
      const account = adAccounts.get(adAccount);
      if (!account) return say(400, { error: { code: 100, error_subcode: 33 } });
      if (token !== account.token) return say(400, { error: { code: 190 } });
      const { name, currency, timezone_name } = account;
      if (!insights) return say(200, { id: `act_${adAccount}`, name, currency, timezone_name });
      const ask = (field: string) => url.searchParams.get(field) ?? '';
      const { since, until } = JSON.parse(ask('time_range')) as { since: string; until: string };
      const hourly = ask('breakdowns') === 'hourly_stats_aggregated_by_advertiser_time_zone';
      if (ask('level') !== 'ad' || ask('time_increment') !== '1') return no();
      if (!ask('after')) insightsAsked.push({ account: adAccount, since, until, hourly });
      if ((Date.parse(until) - Date.parse(since)) / 86_400_000 >= mostAdDays)
        return say(400, { error: { code: 100, error_subcode: 1487534 } });
      const lines = new Map<string, FakeAdHour>();
      for (const one of account.hours) {
        if (one.day < since || one.day > until) continue;
        if (one.deleted && !ask('filtering').includes('DELETED')) continue;
        const place = `${one.ad[0]} ${one.day} ${hourly ? (one.hour ?? 0) : ''}`;
        const old = lines.get(place);
        const sum = (field: 'spend' | 'conversations' | 'purchases' | 'value') =>
          (old?.[field] ?? 0) + (one[field] ?? 0);
        lines.set(place, {
          ...one,
          ...{ spend: sum('spend'), conversations: sum('conversations') },
          ...{ purchases: sum('purchases'), value: sum('value') },
        });
      }
      const from = Number(ask('after') || 0);
      const size = 3;
      const two = (hour: number) => String(hour).padStart(2, '0');
      const data = [...lines.values()].slice(from, from + size).map((one) => ({
        ...{ campaign_id: one.campaign[0], campaign_name: one.campaign[1] },
        ...{ adset_id: one.set[0], adset_name: one.set[1], ad_id: one.ad[0], ad_name: one.ad[1] },
        ...{ account_currency: currency, date_start: one.day, date_stop: one.day },
        spend: one.spend.toFixed(2),
        ...(hourly
          ? {
              hourly_stats_aggregated_by_advertiser_time_zone: `${two(one.hour ?? 0)}:00:00 - ${two(one.hour ?? 0)}:59:59`,
            }
          : {
              actions: [
                { action_type: 'link_click', value: '40' },
                {
                  action_type: 'onsite_conversion.messaging_conversation_started_7d',
                  value: String(one.conversations),
                },
                // Meta names one purchase more than once.
                { action_type: 'purchase', value: String(one.purchases) },
                { action_type: 'omni_purchase', value: String(one.purchases) },
              ],
              action_values: [{ action_type: 'omni_purchase', value: one.value!.toFixed(2) }],
            }),
      }));
      const more = from + size < lines.size;
      return say(200, {
        data,
        paging: {
          ...(!endless && { cursors: { after: String(from + size) } }),
          ...(more && { next: 'https://more.example.test' }),
        },
      });
    }
    const dataset = /^\/(\d+)\/events$/.exec(url.pathname)?.[1];
    if (dataset && request.method === 'POST') {
      const fault = eventFaults.shift();
      const keep = (answer: 'taken' | 'refused' | 'lost') =>
        void events.push({ dataset, token, body: JSON.parse(body), answer });
      if (typeof fault === 'object') {
        keep('refused');
        return say(400, { error: { code: fault.code, fbtrace_id: 'trace-no' } });
      }
      if (fault === 'closed') return say(400, { error: { code: 4 } });
      keep(fault ?? 'taken');
      return fault
        ? response.destroy()
        : say(200, { events_received: 1, messages: [], fbtrace_id: 'trace-yes' });
    }
    const person = people.get(token.replace(/^(lasting-)?person-/, ''));
    if (url.pathname === '/me') return person ? say(200, { id: person.id }) : no();
    if (url.pathname === '/me/permissions')
      return person && granted
        ? say(200, { data: granted.map((permission) => ({ permission, status: 'granted' })) })
        : no();
    const [, about, edge] = /^\/([\w]+)(?:\/(comments|replies|messages))?$/.exec(url.pathname) ?? [];
    if (about && token.startsWith('lasting-person-') && url.searchParams.get('fields') === 'access_token')
      return say(200, { access_token: `lasting-key-of-${about}` });
    if (about && token.startsWith('lasting-key-of-')) {
      const page = token.slice('lasting-key-of-'.length);
      const said = body ? JSON.parse(body) : {};
      if (request.method !== 'GET') {
        calls.push({ method: request.method!, path: url.pathname, body: said, token });
        const refused = refusals.shift();
        if (refused) return say(400, { error: refused });
      }
      const drop = () => {
        if (hangsUp <= 0) return false;
        hangsUp--;
        return !!response.destroy();
      };
      if (edge === 'messages') {
        const one = comments.get(said.recipient?.comment_id);
        if (!one || one.gone) return say(400, { error: { code: 100, error_subcode: 33 } });
        if (one.privately.length) return say(400, { error: { code: 10900 } });
        one.privately.push(said.message.text);
        return drop() || say(200, { recipient_id: one.from, message_id: `m_${one.id}` });
      }
      const one = comments.get(about);
      if (edge && request.method === 'GET')
        return say(200, {
          data: [...comments.values()]
            .filter(({ under, gone }) => under === about && !gone)
            .map(({ id, text, from, at }) => ({
              ...{ id, from: { id: from } },
              ...(edge === 'comments'
                ? { message: text, created_time: new Date(at).toISOString() }
                : { text, timestamp: new Date(at).toISOString() }),
            })),
        });
      if (request.method === 'GET' && looksRefused) return say(400, { error: { code: looksRefused } });
      if (request.method === 'GET' && posts.has(about)) return say(200, { id: about, ...posts.get(about) });
      if (!one || one.gone) return say(400, { error: { code: 100, error_subcode: 33 } });
      if (edge) {
        const id = edge === 'comments' ? `${about.split('_')[0]}_${next++}` : `${next++}`;
        const from = edge === 'comments' ? page : byInstagram(page)!;
        comments.set(id, { ...{ id, under: about, from, text: said.message, at: Date.now() }, ...plain() });
        return drop() || say(200, { id });
      }
      if (request.method === 'DELETE') one.gone = true;
      else one.hidden = said.is_hidden ?? said.hide;
      return drop() || say(200, { success: true });
    }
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
      if (refusesComments && fields.includes('feed')) return no();
      subscribed.push({ page, fields, token });
      return say(200, { success: true });
    }
    return no();
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    people,
    subscribed,
    asked,
    comments,
    posts,
    calls,
    events,
    adAccounts,
    insightsAsked,
    failAds: (...faults: typeof adFaults) => void adFaults.push(...faults),
    limitAdDays: (days: number) => void (mostAdDays = days),
    holdAds: (until: Promise<void>) => void (adGate = until),
    loseAdPages: (lost: boolean) => void (endless = lost),
    failEvents: (...faults: typeof eventFaults) => void eventFaults.push(...faults),
    /** Puts a comment on Meta's side, as if somebody wrote it there. */
    write: (id: string, under: string, from: string, text: string, at = Date.now()) =>
      void comments.set(id, { ...{ id, under, from, text, at }, ...plain() }),
    allow: (permissions: string[] | null) => void (granted = permissions),
    refuse: (code: number, error_subcode?: number) => void refusals.push({ code, error_subcode }),
    /** Does what it is asked and breaks the line before it says so. */
    hangUp: (times = 1) => void (hangsUp = times),
    refuseComments: (refuses: boolean) => void (refusesComments = refuses),
    refuseLooks: (code: number) => void (looksRefused = code),
    refuseReferrals: (refuses: boolean) => void (refusesReferrals = refuses),
    close: () =>
      new Promise<unknown>((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
