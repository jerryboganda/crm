import { isIP } from 'node:net';
import { proxyList } from './config.ts';
import { scoped } from './db.ts';
import { ClientError } from './http.ts';

/** Requests allowed per window of seconds. */
const budgets = {
  api: [600, 60],
  /** One message makes up to four reports, and fifty people can send several hundred a minute. */
  webhook: [6000, 60],
  create: [20, 3600],
  join: [10, 600],
  invite: [60, 3600],
  export: [10, 600],
  download: [60, 600],
  import: [60, 600],
  upload: [120, 600],
  connection: [30, 3600],
  /** Answering, ending and placing calls. */
  calls: [300, 3600],
  lookup: [60, 600],
  draft: [60, 600],
  pay: [300, 60],
  /** Public pages that look something up for a person without an account. */
  visitor: [300, 60],
  /** One business's programs together, however many keys they use. */
  client: [600, 60],
  /** One program of the operator, across every one of its tools. */
  assistant: [120, 60],
  authenticator: [10, 600],
  recovery: [30, 600],
} as const;
type Budget = keyof typeof budgets;

export async function take(key: string, max: number, seconds: number) {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ count: number; wait: number }>(
      `insert into request_limits as l (key,count,resets_at) values ($1,1,now()+make_interval(secs=>$2))
       on conflict (key) do update set
         count=case when l.resets_at<=now() then 1 else least(l.count,1000000)+1 end,
         resets_at=case when l.resets_at<=now() then excluded.resets_at else l.resets_at end
       returning count,ceil(extract(epoch from resets_at-now()))::int wait`,
      [key, seconds],
    ),
  );
  return { allowed: rows[0].count <= max, retryAfter: Math.max(1, rows[0].wait) };
}

export async function limit(budget: Budget, subject: string) {
  const [max, seconds] = budgets[budget];
  const { allowed, retryAfter } = await take(`${budget}:${subject}`.slice(0, 200), max, seconds);
  if (!allowed) throw new ClientError(429, 'tooMany', { retryAfter });
}

export const limitAction = (action: string, user: string) =>
  action in budgets ? limit(action as Budget, user) : undefined;

/** Walks the forwarded chain from the nearest hop, because a caller can write anything at its far end. */
export function clientAddress(headers: Headers, trusted = proxyList(process.env.CRM_TRUSTED_PROXIES)) {
  const chain = (headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim());
  for (const hop of chain.reverse()) {
    const version = isIP(hop);
    if (!version) break;
    if (!trusted.check(hop, version === 6 ? 'ipv6' : 'ipv4')) return hop;
  }
  return 'unknown';
}

/** Counts by sender as well as workspace, so a stranger cannot use up the real provider's allowance. */
export const limitWebhook = (workspace: string, request: Request) =>
  limit('webhook', `${workspace}:${clientAddress(request.headers)}`);
