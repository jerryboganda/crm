import { z } from 'zod';
import { audit } from './access.ts';
import { requireOwner } from './channel-account.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import {
  conversionIssue,
  type ConversionState,
  noteRefund,
  type Settings,
  settingsOf,
} from './conversion-events.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { settleIssues } from './issues.ts';
import { enqueue } from './jobs.ts';
import { hashedEmail, sendToMeta } from './meta-conversions.ts';
import { open, seal } from './vault.ts';
import { seen } from './views.ts';

const sealFor = (workspace: string) => `conversions:${workspace}`;
export const keyOf = (workspace: string, { secret }: Settings) => open(sealFor(workspace), secret);

const flag = z.boolean();
export const conversionAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      on: flag,
      dataset: z
        .string()
        .trim()
        .regex(/^\d{5,30}$/),
      /** Left out while the stored one stays. */
      token: z.string().trim().min(20).max(1000).optional(),
      website: z.enum(['crm', 'website']),
      chat: flag,
      needsConsent: flag,
      contactDetails: flag,
      testCode: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{3,60}$/)
        .nullable(),
    })
    .strict(),
  z.object({ action: z.literal('remove') }).strict(),
  z.object({ action: z.literal('try') }).strict(),
  z.object({ action: z.literal('again'), event: uuid }).strict(),
  /** Somebody looked in Meta's Events Manager, which is the only place that knows. */
  z.object({ action: z.literal('settle'), event: uuid, arrived: flag }).strict(),
]);
export type ConversionAction = z.infer<typeof conversionAction>;

const requeue = async (tx: Transaction, workspace: string, ids: string[], actor: string) => {
  await tx.query(
    `update conversion_events set state='queued',reason=null,attempted_at=null,settled_at=null,answer_code=null,trace=null,
       settled_by=$2 where id=any($1::uuid[])`,
    [ids, actor],
  );
  for (const id of ids) await enqueue(tx, workspace, 'conversion.send', id);
};

async function save(
  tx: Transaction,
  workspace: string,
  actor: string,
  { action: _, token, ...given }: Extract<ConversionAction, { action: 'save' }>,
) {
  const before = await settingsOf(tx);
  if (!before && !token) throw new ClientError(400, 'conversionTokenNeeded');
  const secret = token ? await seal(sealFor(workspace), token) : before!.secret;
  await tx.query(
    `insert into conversion_settings as s (workspace_id,dataset,secret,on_at,website,chat,needs_consent,contact_details,test_code,changed_by)
     values ($1,$2,$3,case when $4::boolean then now() end,$5,$6,$7,$8,$9,$10)
     on conflict (workspace_id) do update set dataset=excluded.dataset,secret=excluded.secret,
       on_at=case when $4::boolean then coalesce(s.on_at,now()) end,website=excluded.website,chat=excluded.chat,
       needs_consent=excluded.needs_consent,contact_details=excluded.contact_details,test_code=excluded.test_code,
       failure=case when $11::boolean then null else s.failure end,changed_by=excluded.changed_by,changed_at=now()`,
    [
      ...[workspace, given.dataset, secret, given.on, given.website, given.chat, given.needsConsent],
      ...[given.contactDetails, given.testCode, actor, !!token || given.dataset !== before?.dataset],
    ],
  );
  await audit(tx, workspace, actor, 'conversions.saved', workspace, {
    before: before && plain(before),
    after: { ...given, newToken: !!token },
  });
  if (!token && given.dataset === before?.dataset) return;
  await settleIssues(tx, 'connection', conversionIssue, 'Working again');
  if (!given.on) return;
  // What Meta refused because of the old key goes out now, as far as it is still recent enough.
  const { rows } = await tx.query<{ id: string }>(
    "select id from conversion_events where state='failed' and reason in ('token','permission')",
  );
  await requeue(
    tx,
    workspace,
    rows.map(({ id }) => id),
    actor,
  );
}
const plain = ({ secret: _, failure: __, changed_at: ___, ...shown }: Settings) => shown;

/** Sends an event that means nothing, to see in Events Manager that the dataset and the token belong together. */
async function tryOut(actor: string, workspace: string, email: string) {
  const settings = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const found = await settingsOf(tx);
      if (!found?.test_code) throw new ClientError(409, 'conversionTestCode');
      return found;
    },
    'conversions.try',
  );
  const answer = await sendToMeta(
    { dataset: settings.dataset, key: await keyOf(workspace, settings), test: settings.test_code },
    {
      event_name: 'TestEvent',
      event_id: crypto.randomUUID(),
      event_time: Math.floor(Date.now() / 1000),
      action_source: 'other',
      user_data: { em: [hashedEmail(email)] },
    },
  );
  await scoped(actor, workspace, async (tx) => {
    const failure = answer.took ? null : answer.why;
    if (answer.took || failure === 'token' || failure === 'permission')
      await tx.query('update conversion_settings set failure=$1', [failure]);
    if (answer.took) await settleIssues(tx, 'connection', conversionIssue, 'Working again');
    await audit(tx, workspace, actor, 'conversions.tried', workspace);
  });
  return answer;
}

export async function actConversions(
  { id: actor, email }: { id: string; email: string },
  workspace: string,
  action: ConversionAction,
) {
  uuid.parse(workspace);
  if (action.action === 'try') return { tried: await tryOut(actor, workspace, email) };
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      if (action.action === 'save') return save(tx, workspace, actor, action);
      if (action.action === 'remove') {
        await tx.query('delete from conversion_settings');
        await settleIssues(tx, 'connection', conversionIssue, 'Disconnected');
        return audit(tx, workspace, actor, 'conversions.removed', workspace);
      }
      const { rows } = await tx.query<{ state: ConversionState; ref: string }>(
        'select state,ref from conversion_events where id=$1 for update',
        [action.event],
      );
      if (!rows[0]) throw new ClientError(404, 'missing', { subject: action.event });
      if (rows[0].state !== (action.action === 'again' ? 'failed' : 'unsure'))
        throw new ClientError(409, 'conversionSettled');
      if (action.action === 'settle' && action.arrived) {
        await tx.query(
          "update conversion_events set state='sent',reason=null,settled_at=now(),settled_by=$2 where id=$1",
          [action.event, actor],
        );
        await noteRefund(tx, workspace, rows[0].ref);
      } else {
        // It would only be written off as not sent, for good.
        if (!(await settingsOf(tx))?.on) throw new ClientError(409, 'conversionsOff');
        await requeue(tx, workspace, [action.event], actor);
      }
      await audit(
        tx,
        workspace,
        actor,
        action.action === 'again' ? 'conversions.sent_again' : 'conversions.settled',
        action.event,
        action.action === 'settle' ? { after: { arrived: action.arrived } } : undefined,
      );
    },
    `conversions.${action.action}`,
  );
  return {};
}

export type LoggedConversion = {
  id: string;
  ref: string;
  name: 'Purchase' | 'OrderReturned';
  event_id: string;
  place: 'chat' | 'website';
  channel: 'whatsapp' | 'messenger' | 'instagram' | null;
  state: ConversionState;
  reason: string | null;
  occurred_at: string;
  settled_at: string | null;
  amount: number;
  currency: string;
  test: boolean;
  matched: string[];
  answer_code: number | null;
  trace: string | null;
  settled_by: string | null;
  item: string;
  customer: string;
};
const logged = `e.id,e.ref,e.name,e.event_id,e.place,e.channel,e.state,e.reason,e.occurred_at,e.settled_at,e.amount::float8 amount,
  e.currency,e.test,e.matched,e.answer_code,e.trace`;

/** What the page of one order says about it. */
export const conversionsOf = async (tx: Transaction, ref: string) =>
  (
    await tx.query<Pick<LoggedConversion, 'name' | 'state' | 'reason' | 'settled_at' | 'test'>>(
      'select name,state,reason,settled_at,test from conversion_events where ref=$1 order by created_at,name desc',
      [ref],
    )
  ).rows;

export const conversionFilters = z.object({
  show: z.enum(['all', 'sent', 'waiting', 'not_sent']).default('all'),
  cursor: cursor.optional(),
});
const shown = {
  all: null,
  sent: ['sent'],
  waiting: ['queued', 'sending', 'unsure', 'failed'],
  not_sent: ['skipped'],
} as const;
const pageSize = 50;

export const readConversions = (
  actor: string,
  workspace: string,
  { show, cursor: from }: z.infer<typeof conversionFilters>,
) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const settings = await settingsOf(tx);
      const { rows } = await tx.query<LoggedConversion & { at: string }>(
        `select ${logged},m.name settled_by,q.name item,n.name customer,
           to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at
         from conversion_events e join orders o on (o.workspace_id,o.ref)=(e.workspace_id,e.ref)
           join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
           join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
           join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
           left join memberships m on (m.workspace_id,m.user_id)=(e.workspace_id,e.settled_by)
         where ($1::text[] is null or e.state=any($1::text[]))
           and ($2::timestamptz is null or (e.created_at,e.id)<($2::timestamptz,$3::uuid))
         order by e.created_at desc,e.id desc limit ${pageSize + 1}`,
        [shown[show], from?.[0] ?? null, from?.[1] ?? null],
      );
      // The settings stand on the same page, and an empty log names nobody.
      if (rows.length) await seen(tx, workspace, actor, 'list', 'conversions');
      const page = rows.slice(0, pageSize);
      const last = page.at(-1);
      return {
        settings: settings ? plain(settings) : null,
        failure: settings?.failure ?? null,
        savedAt: settings?.changed_at.toISOString() ?? null,
        rows: page.map(({ at: _, ...row }) => row as LoggedConversion),
        next: rows.length > pageSize && last ? encodeCursor(last.at, last.id) : null,
      };
    },
    'conversions.read',
  );
export type Conversions = Awaited<ReturnType<typeof readConversions>>;
