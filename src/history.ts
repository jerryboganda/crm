import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { audit } from './access.ts';
import { Chatwoot } from './chatwoot.ts';
import { chatwootPublic, chatwootServer, metaGraph } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { channelFields, type Channel } from './inbound.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job, PermanentFailure } from './jobs.ts';
import { open, seal } from './vault.ts';

/** Meta accepts one request, within a day of the number joining. After that the number has to join again. */
const requestHours = 24;
/** Pictures and voice notes from the last days follow the messages, so deliveries keep coming here for a while. */
const relayDays = 2;
const declined = 2593109;

export type HistoryImport = {
  id: string;
  channel_id: string;
  state: 'requested' | 'running' | 'done' | 'refused' | 'failed';
  progress: number;
  messages: number;
  failure: string | null;
};
export const historyFor = async (tx: Transaction) =>
  (
    await tx.query<HistoryImport>(
      `select distinct on (channel_id) id,channel_id,state,progress,messages,failure from history_imports
       order by channel_id,consented_at desc,id`,
    )
  ).rows;

const seals = (workspace: string, id: string) => `history:${workspace}:${id}`;

export async function requestHistory(tx: Transaction, workspace: string, actor: string, channel: string) {
  const { rows } = await tx.query<{ late: boolean; open: boolean }>(
    `select connected_at<now()-make_interval(hours=>${requestHours}) late,
       exists (select 1 from history_imports where channel_id=$1 and state in ('requested','running','done')) open
     from channels where id=$1`,
    [channel],
  );
  if (rows[0].open) throw new ClientError(409, 'historyAsked');
  if (rows[0].late) throw new ClientError(409, 'historyLate');
  const id = crypto.randomUUID();
  await tx.query(
    'insert into history_imports (workspace_id,id,channel_id,requested_by) values ($1,$2,$3,$4)',
    [workspace, id, channel, actor],
  );
  await enqueue(tx, workspace, 'history.request', id);
}

const providerConfig = z.object({
  api_key: z.string().min(1),
  phone_number_id: z.string().regex(/^\d+$/),
  business_account_id: z.string().regex(/^\d+$/),
  webhook_verify_token: z.string().min(1),
  app_secret: z.string().min(1).nullish(),
});

async function whatsapp(workspace: string, id: string) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ external_id: string; state: HistoryImport['state'] }>(
      `select h.external_id,i.state from history_imports i join channels h
         on (h.workspace_id,h.id)=(i.workspace_id,i.channel_id) where i.id=$1 and h.archived_at is null`,
      [id],
    );
    return rows[0] && { ...rows[0], api: await credentialsFor(tx, workspace, 'chatwoot', 'api') };
  });
  if (!found?.api?.secrets[0]) return null;
  const inboxes = await new Chatwoot(chatwootServer()).inboxes(
    Number(found.api.external_id),
    found.api.secrets[0],
  );
  const inbox = inboxes.find((entry) => String(entry.id) === found.external_id);
  const config = providerConfig.safeParse(inbox?.provider_config);
  const secret = config.data?.app_secret ?? process.env.CRM_META_APP_SECRET;
  return config.success && secret && inbox?.phone_number
    ? { state: found.state, config: config.data, secret, phone: inbox.phone_number }
    : null;
}

async function graph(path: string, token: string, body: object) {
  const answer = await fetch(`${metaGraph()}/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (answer.ok) return;
  const problem = (await answer.json().catch(() => null)) as { error?: { code?: number } } | null;
  // Meta takes the request once, so its refusal is final. Only a fault on its side is worth another try.
  if (answer.status < 500 && answer.status !== 429)
    throw new PermanentFailure(`Meta refused with ${problem?.error?.code ?? answer.status}`);
  throw new Error(`Meta answered ${answer.status}`);
}

const hookOn = (server: string | undefined, phone: string) =>
  `${server}/webhooks/whatsapp/${encodeURIComponent(phone)}`;
const fail = (workspace: string, id: string, failure: string) =>
  scoped('', workspace, (tx) =>
    tx.query(
      "update history_imports set state='failed',failure=$2,finished_at=now() where id=$1 and state in ('requested','running')",
      [id, failure],
    ),
  );

/**
 * The message server ignores past messages, so for a short time the number's deliveries come here first.
 * Each one is passed on unchanged, and the message server stays the only one that sends.
 */
export async function askForHistory({ workspace_id: workspace, subject: id, attempts }: Job) {
  const target = await whatsapp(workspace, id);
  if (!target) return void (await fail(workspace, id, 'historySetup'));
  if (target.state !== 'requested') return;
  const { config, secret } = target;
  try {
    const verify = randomBytes(24).toString('hex');
    const sealed = await seal(seals(workspace, id), JSON.stringify({ secret, verify, phone: target.phone }));
    await scoped('', workspace, (tx) =>
      tx.query('update history_imports set sealed=$2 where id=$1', [id, sealed]),
    );
    await graph(`${config.business_account_id}/subscribed_apps`, config.api_key, {
      subscribed_fields: ['messages', 'smb_message_echoes', 'smb_app_state_sync', 'history'],
    });
    await graph(config.phone_number_id, config.api_key, {
      webhook_configuration: {
        override_callback_uri: `${origin}/api/webhooks/whatsapp/${workspace}/${id}`,
        verify_token: verify,
      },
    });
    await scoped('', workspace, (tx) => enqueue(tx, workspace, 'history.finish', id, relayDays * 86_400));
    await graph(`${config.phone_number_id}/smb_app_data`, config.api_key, {
      messaging_product: 'whatsapp',
      sync_type: 'history',
    });
  } catch (error) {
    if (!(error instanceof PermanentFailure) && attempts < 5) throw error;
    await fail(workspace, id, 'historyRefused');
    await scoped('', workspace, (tx) => enqueue(tx, workspace, 'history.finish', id));
    return;
  }
  await scoped('', workspace, (tx) =>
    tx.query("update history_imports set state='running' where id=$1 and state='requested'", [id]),
  );
}

/** Sends the number's deliveries straight to the message server again. */
export async function finishHistory({ workspace_id: workspace, subject: id }: Job) {
  const target = await whatsapp(workspace, id);
  if (target)
    await graph(target.config.phone_number_id, target.config.api_key, {
      webhook_configuration: {
        override_callback_uri: hookOn(chatwootPublic(), target.phone),
        verify_token: target.config.webhook_verify_token,
      },
    });
  await scoped('', workspace, async (tx) => {
    await tx.query('update history_imports set sealed=null where id=$1', [id]);
    await tx.query(
      `update history_imports set state=case when messages>0 then 'done' else 'failed' end,
         failure=case when messages=0 then 'historySilent' end,finished_at=now() where id=$1 and state='running'`,
      [id],
    );
  });
}

async function secretsOf(workspace: string, id: string) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ sealed: string | null }>('select sealed from history_imports where id=$1', [id]),
  );
  if (!rows[0]?.sealed) return null;
  return JSON.parse(await open(seals(workspace, id), rows[0].sealed)) as {
    secret: string;
    verify: string;
    phone: string;
  };
}

const same = (left: string, right: string) => {
  const [a, b] = [Buffer.from(left), Buffer.from(right)];
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Meta asks for this once, to see that the new address answers for the same app. */
export async function confirmHook(workspace: string, id: string, search: URLSearchParams) {
  const held = await secretsOf(workspace, id);
  const challenge = search.get('hub.challenge') ?? '';
  if (
    !held ||
    search.get('hub.mode') !== 'subscribe' ||
    !same(search.get('hub.verify_token') ?? '', held.verify) ||
    !/^[\w-]{1,200}$/.test(challenge)
  )
    throw new ClientError(403, 'denied');
  return new Response(challenge, { headers: { 'content-type': 'text/plain' } });
}

const past = z.looseObject({
  from: z.string().optional(),
  id: z.string().min(1).max(500),
  timestamp: z.coerce.number().int().positive(),
  type: z.string(),
  text: z.looseObject({ body: z.string() }).optional(),
  history_context: z.looseObject({ status: z.string().optional() }).nullish(),
});
const value = z.looseObject({
  metadata: z.looseObject({ phone_number_id: z.string() }).optional(),
  history: z
    .array(
      z.looseObject({
        metadata: z.looseObject({ progress: z.number().min(0).max(100).optional() }).optional(),
        errors: z.array(z.looseObject({ code: z.number() })).optional(),
        threads: z
          .array(z.looseObject({ id: z.string().optional(), messages: z.array(z.unknown()) }))
          .optional(),
      }),
    )
    .min(1),
});
const envelope = z.looseObject({
  entry: z.array(
    z.looseObject({ changes: z.array(z.looseObject({ field: z.string(), value: z.unknown() })) }),
  ),
});
type Past = z.infer<typeof past>;

const states: Record<string, string> = {
  SENT: 'sent',
  DELIVERED: 'delivered',
  READ: 'read',
  PLAYED: 'read',
  ERROR: 'failed',
};

const caption = (message: Past) => {
  const part = message[message.type] as { body?: unknown; caption?: unknown } | undefined;
  const words = message.text?.body ?? part?.caption ?? part?.body;
  return typeof words === 'string' ? words.slice(0, 20_000) : '';
};

async function threadFor(tx: Transaction, workspace: string, channel: Channel, phone: string) {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230025))', [`${channel.id}:${phone}`]);
  const key = `phone:${phone}`;
  const { rows } = await tx.query<{ id: string }>(
    'select id from conversations where channel_id=$1 and person_key=$2 order by created_at limit 1',
    [channel.id, key],
  );
  if (rows[0]) return rows[0].id;
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await tx.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
    workspace,
    contact,
    `+${phone}`,
  ]);
  await tx.query(
    `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
     values ($1,gen_random_uuid(),$2,'phone',$3,now())`,
    [workspace, contact, `+${phone}`],
  );
  await tx.query(
    `insert into conversations (workspace_id,id,contact_id,channel,channel_id,person_key,team_id,imported)
     values ($1,$2,$3,$4,$5,$6,$7,true)`,
    [workspace, conversation, contact, channel.name ?? channel.kind, channel.id, key, channel.team_id],
  );
  return conversation;
}

/** Past messages are stored for reading only. Nothing here alerts anyone, assigns a chat or starts a send. */
async function store(workspace: string, id: string, body: z.infer<typeof value>) {
  for (const chunk of body.history) {
    if (chunk.errors?.length) {
      const refused = chunk.errors.some(({ code }) => code === declined);
      await scoped('', workspace, (tx) =>
        tx.query(
          "update history_imports set state=$2,failure=$3,finished_at=now() where id=$1 and state in ('requested','running')",
          [id, refused ? 'refused' : 'failed', refused ? 'historyDeclined' : 'historyRefused'],
        ),
      );
      continue;
    }
    for (const thread of chunk.threads ?? []) {
      // Groups are never part of the official import. A thread without a number cannot be matched to a customer.
      const phone = /^\+?(\d{5,15})$/.exec(thread.id ?? '')?.[1];
      if (!phone) continue;
      await scoped('', workspace, async (tx) => {
        const { rows } = await tx.query<Channel>(
          `select ${channelFields} from channels where archived_at is null
             and id=(select channel_id from history_imports where id=$1)`,
          [id],
        );
        if (!rows[0]) return;
        const conversation = await threadFor(tx, workspace, rows[0], phone);
        let added = 0;
        for (const entry of thread.messages) {
          const message = past.safeParse(entry).data;
          if (!message) continue;
          const incoming = message.from?.replace(/\D/g, '') === phone;
          const stored = await tx.query<{ id: string }>(
            `insert into messages (workspace_id,id,conversation_id,direction,text,created_at,source_id,imported,sent_from,state)
             values ($1,gen_random_uuid(),$2,$3,$4,to_timestamp($5),$6,true,$7,$8) on conflict do nothing returning id`,
            [
              workspace,
              conversation,
              incoming ? 'incoming' : 'outgoing',
              caption(message),
              message.timestamp,
              message.id,
              incoming ? null : 'phone',
              incoming ? null : (states[message.history_context?.status ?? ''] ?? 'sent'),
            ],
          );
          if (!stored.rows[0]) continue;
          added++;
          if (message.type !== 'text' && !caption(message))
            await tx.query(
              `insert into attachments (workspace_id,id,conversation_id,message_id,name,voice,failure)
               values ($1,gen_random_uuid(),$2,$3,$4,$5,'historyFile')`,
              [
                workspace,
                conversation,
                stored.rows[0].id,
                message.type.replace(/[^a-z_]/g, '').slice(0, 40) || 'file',
                message.type === 'audio',
              ],
            );
        }
        await tx.query('update history_imports set messages=messages+$2 where id=$1', [id, added]);
      });
    }
    const progress = chunk.metadata?.progress ?? 0;
    await scoped('', workspace, async (tx) => {
      const { rows } = await tx.query<{ state: string }>(
        `update history_imports set progress=greatest(progress,$2),
           state=case when $2=100 then 'done' else 'running' end,
           finished_at=case when $2=100 then now() end
         where id=$1 and state in ('requested','running') returning state`,
        [id, Math.round(progress)],
      );
      if (rows[0]?.state === 'done') await audit(tx, workspace, 'system', 'channel.history-imported', id);
    });
  }
}

export async function receiveWhatsapp(workspace: string, id: string, request: Request, raw: Uint8Array) {
  const held = await secretsOf(workspace, id);
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  const expected = held && `sha256=${createHmac('sha256', held.secret).update(raw).digest('hex')}`;
  if (!held || !expected || !same(signature, expected)) throw new ClientError(401, 'unverified');
  const body = envelope.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)));
  const changes = body.entry.flatMap((entry) => entry.changes);
  for (const change of changes)
    if (change.field === 'history') {
      const found = value.safeParse(change.value);
      if (found.success) await store(workspace, id, found.data);
    }
  if (changes.every(({ field }) => field === 'history')) return { status: 'received' };
  // Meta sends a delivery again until it is accepted, so the message server's own answer decides.
  const passed = await fetch(hookOn(chatwootServer(), held.phone), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    body: new Uint8Array(raw),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!passed.ok) throw new ClientError(503, 'unavailable');
  return { status: 'received' };
}
