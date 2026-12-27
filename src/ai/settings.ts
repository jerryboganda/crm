import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, leadsAll, membership } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { limit } from '../limits.ts';
import { homeOf } from '../places.ts';
import { sharesOf } from '../quality.ts';
import { open, seal } from '../vault.ts';
import { guardedFetch } from './fetch.ts';
import { measured } from './calibration.ts';
import {
  type ActiveService,
  type AiSettings,
  AiFailure,
  answer,
  failureCode,
  hear,
  type Operation,
  sealFor,
  serviceFields,
  settingsOf,
  usedThisMonth,
} from './gateway.ts';
import { featureRow } from './features.ts';
import { holdBack } from './mode.ts';
import {
  endpointAddress,
  endpointFor,
  modelsFor,
  providerIds,
  providers,
  type Purpose,
  type Service,
  type Training,
} from './providers.ts';
import { endPasses, holdTopics, versionsNow } from './versions.ts';

const purposes = ['text', 'backup', 'speech'] as const;
const price = z.number().min(0).max(100_000).nullable().default(null);
const source = {
  purpose: z.enum(purposes),
  provider: z.enum(providerIds),
  endpoint: endpointAddress.optional(),
  /** Left out when the key is already known, from another connection to the same provider or a finished sign-in. */
  key: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{8,2000}$/)
    .optional(),
  signIn: uuid.optional(),
};
export const aiAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('models'), ...source }),
  z.object({
    action: z.literal('connect'),
    ...source,
    model: z
      .string()
      .trim()
      .regex(/^[\w.:/@-]{1,200}$/),
    inputPrice: price,
    outputPrice: price,
    minutePrice: price,
    agreed: z.boolean(),
  }),
  z.object({ action: z.literal('disconnect'), purpose: z.enum(purposes) }),
  z.object({
    action: z.literal('save'),
    drafts: z.boolean(),
    voice: z.boolean(),
    checks: z.enum(['off', 'silent', 'on']),
    arabic: z.enum(['egyptian', 'standard']).optional(),
    textCap: z.number().int().min(10_000).max(1_000_000_000),
    speechMinutes: z.number().int().min(1).max(160_000),
  }),
  z.object({ action: z.literal('pause'), paused: z.boolean() }),
  z
    .object({
      action: z.literal('limits'),
      textCap: z.number().int().min(10_000).max(1_000_000_000),
      speechMinutes: z.number().int().min(1).max(160_000),
    })
    .strict(),
  z.object({ action: z.literal('sign-in') }),
  z.object({ action: z.literal('signed-in'), state: uuid, code: z.string().min(1).max(2000) }),
]);
type AiAction = z.infer<typeof aiAction>;
type Source = Extract<AiAction, { action: 'models' }>;

async function requireOwner(tx: Transaction, workspace: string, actor: string) {
  if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
}

const signInSeal = (workspace: string, id: string) => `ai-sign-in:${workspace}:${id}`;

/** The typed key, or one this business already gave us for the same provider. */
async function keyFor(tx: Transaction, workspace: string, actor: string, from: Source) {
  if (from.key) return from.key;
  if (from.signIn) {
    const { rows } = await tx.query<{ secret: string }>(
      'select secret from ai_sign_ins where id=$1 and user_id=$2 and expires_at>now()',
      [from.signIn, actor],
    );
    const known = rows[0] && (await open(signInSeal(workspace, from.signIn), rows[0].secret));
    if (!known?.startsWith('key:')) throw new ClientError(409, 'aiSignIn');
    return known.slice(4);
  }
  const { rows } = await tx.query<{ id: string; secret: string }>(
    `select id,secret from ai_services where provider=$1 and endpoint is not distinct from $2 and removed_at is null
     order by purpose=$3 desc,connected_at desc limit 1`,
    [from.provider, endpointFor(from.provider, from.endpoint ?? null), from.purpose],
  );
  if (!rows[0]) throw new ClientError(400, 'aiKeyMissing');
  return open(sealFor(workspace, rows[0].id), rows[0].secret);
}

/** One second of silence. A service that takes it has proved the key, the address and the model. */
function silence() {
  const rate = 16_000;
  const wav = Buffer.alloc(44 + rate * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + rate * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(rate * 2, 40);
  return wav;
}

const probe = z.object({ word: z.string(), count: z.number().int() });

/** Finds out what the service can really do before anything depends on it. */
async function tryOut(service: Service, key: string) {
  const candidate = { ...service, secret: '' } as ActiveService;
  if (service.purpose === 'speech') {
    try {
      await hear(candidate, key, silence(), [], 45_000);
    } catch (error) {
      const code = failureCode(error);
      if (code !== 'aiNoWords') throw new AiFailure(code);
    }
    return { enforces: false, tokens: 0 };
  }
  let last = 'aiUnclear';
  for (const enforces of [true, false]) {
    try {
      const { value, usage } = await answer(
        { ...candidate, enforces_schema: enforces },
        key,
        {
          system: 'You are being checked for whether you can follow a format.',
          prompt: 'Give the word "ready" and the count 3.',
          schema: probe,
        },
        45_000,
      );
      if (value.count === 3) return { enforces, tokens: usage.totalTokens ?? 0 };
      last = 'aiUnclear';
    } catch (error) {
      last = failureCode(error);
      // Only an answer in the wrong shape is worth asking again another way.
      if (!['aiRefused', 'aiUnclear', 'aiUnavailable'].includes(last)) break;
    }
  }
  throw new AiFailure(last);
}

export type AiService = {
  purpose: Purpose;
  provider: Service['provider'];
  endpoint: string | null;
  model: string;
  key_hint: string;
  input_price: number | null;
  output_price: number | null;
  minute_price: number | null;
  connected_at: string;
  /** Null until it has been used. */
  last_failure: { code: string; at: string } | null;
};
export type AiSpending = {
  operation: Operation;
  calls: number;
  failed: number;
  tokens: number;
  seconds: number;
  cost: number | null;
};

/** What the AI services did in one month of the business's own calendar, and what that cost at the prices its owner entered. */
export const aiSpending = async (tx: Transaction, workspace: string, month: string | null = null) =>
  (
    await tx.query<AiSpending>(
      `select u.operation,count(*)::int calls,count(*) filter (where u.state='failed')::int failed,
         sum(u.input_tokens+u.output_tokens)::float8 tokens,sum(u.audio_seconds)::float8 seconds,
         case when bool_and((u.input_tokens=0 or s.input_price is not null) and (u.output_tokens=0 or s.output_price is not null)
             and (u.audio_seconds=0 or s.minute_price is not null)) then
           sum(u.input_tokens*coalesce(s.input_price,0)/1e6+u.output_tokens*coalesce(s.output_price,0)/1e6
             +u.audio_seconds*coalesce(s.minute_price,0)/60)::float8 end cost
       from ai_usage u join ai_services s on (s.workspace_id,s.id)=(u.workspace_id,u.service_id)
         join workspaces w on w.id=u.workspace_id
         cross join lateral (select coalesce($2::date,date_trunc('month',now() at time zone w.time_zone)::date) first) f
       where u.workspace_id=$1 and u.finished_at is not null and u.started_at>=f.first::timestamp at time zone w.time_zone
         and u.started_at<(f.first+interval '1 month') at time zone w.time_zone
       group by u.operation order by u.operation`,
      [workspace, month],
    )
  ).rows;

async function read(tx: Transaction, workspace: string) {
  const settings = await settingsOf(tx);
  const services = (
    await tx.query<AiService>(
      `select purpose,provider,endpoint,model,key_hint,input_price::float8,output_price::float8,minute_price::float8,connected_at,
         (select case when u.state='failed' then json_build_object('code',u.failure,'at',u.finished_at) end from ai_usage u
           where u.service_id=s.id and u.finished_at is not null order by u.finished_at desc limit 1) last_failure
       from ai_services s where removed_at is null order by purpose`,
    )
  ).rows;
  const spending = await aiSpending(tx, workspace);
  return {
    settings: {
      drafts: settings?.drafts ?? false,
      voice: settings?.voice ?? false,
      checks: settings?.checks ?? ('off' as const),
      arabic: settings?.arabic ?? ('standard' as const),
      textCap: settings?.text_cap ?? 2_000_000,
      speechMinutes: Math.round((settings?.speech_cap ?? 36_000) / 60),
      paused: !!settings?.paused_at,
      agreed: !!settings?.agreed_at,
    },
    services,
    /** What an owner can connect, so a screen never lists a provider this app cannot reach. */
    providers: providerIds.map((id) => {
      const about: { name: string; speech: boolean; address?: true; training: Training; terms?: string } =
        providers[id];
      const { name, speech, training, terms = null } = about;
      return { id, name, speech, address: !!about.address, training, terms };
    }),
    used: await usedThisMonth(tx, workspace),
    spending,
  };
}
type Settings = Awaited<ReturnType<typeof read>>;
/** What was used is missing for a supervisor of single teams. */
export type AiOverview = Omit<Settings, 'used'> & {
  used: Settings['used'] | null;
  /** Percent of the replies by staff that the service reads. It is set beside the quality guide. */
  checkShare: number;
  mayEdit: boolean;
};

const view = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
      return {
        ...(await read(tx, workspace)),
        // The bill is for every team together.
        ...(!leadsAll(member) && { used: null, spending: [] }),
        checkShare: (await sharesOf(tx)).checkShare,
        mayEdit: member.role === 'owner',
      } satisfies AiOverview;
    },
    'ai.view',
  );

export async function aiSettings(actor: string, workspace: string, action?: AiAction) {
  uuid.parse(workspace);
  if (!action) return view(actor, workspace);
  const attempt = `ai.${action.action}`;
  const own = <T>(work: (tx: Transaction) => Promise<T>) =>
    scoped(
      actor,
      workspace,
      async (tx) => {
        await requireOwner(tx, workspace, actor);
        return work(tx);
      },
      attempt,
    );
  switch (action.action) {
    case 'models': {
      const key = await own((tx) => keyFor(tx, workspace, actor, action));
      await limit('connection', actor);
      const endpoint = endpointFor(action.provider, action.endpoint ?? null);
      return { models: await modelsFor(action.provider, endpoint, key, action.purpose) };
    }
    case 'connect': {
      const endpoint = endpointFor(action.provider, action.endpoint ?? null);
      const key = await own(async (tx) => {
        if (!action.agreed && !(await settingsOf(tx))?.agreed_at) throw new ClientError(400, 'aiAgree');
        return keyFor(tx, workspace, actor, { ...action, action: 'models' });
      });
      await limit('connection', actor);
      const service = {
        id: crypto.randomUUID(),
        purpose: action.purpose,
        provider: action.provider,
        endpoint,
        model: action.model,
        enforces_schema: false,
      };
      const { enforces, tokens } = await tryOut(service, key);
      const secret = await seal(sealFor(workspace, service.id), key);
      await own(async (tx) => {
        // First, as everywhere else, so nobody who settles a topic meanwhile waits for this and this for them.
        await holdTopics(tx, workspace);
        await tx.query(
          `insert into ai_settings (workspace_id,agreed_at,agreed_by) values ($1,now(),$2)
           on conflict (workspace_id) do update set agreed_at=coalesce(ai_settings.agreed_at,excluded.agreed_at),
             agreed_by=coalesce(ai_settings.agreed_by,excluded.agreed_by)`,
          [workspace, actor],
        );
        const { model: before } = await versionsNow(tx);
        await tx.query(
          'update ai_services set removed_at=now(),secret=null where purpose=$1 and removed_at is null',
          [action.purpose],
        );
        await tx.query(
          `insert into ai_services (workspace_id,${serviceFields},secret,key_hint,input_price,output_price,minute_price,connected_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            workspace,
            service.id,
            service.purpose,
            service.provider,
            endpoint,
            service.model,
            enforces,
            secret,
            key.slice(-4),
            action.inputPrice,
            action.outputPrice,
            action.minutePrice,
            actor,
          ],
        );
        await tx.query(
          `insert into ai_usage (workspace_id,service_id,operation,state,input_tokens,audio_seconds,finished_at)
           values ($1,$2,'test','done',$3,$4,now())`,
          [workspace, service.id, tokens, action.purpose === 'speech' ? 1 : 0],
        );
        // Findings from a model nobody has measured go back to being a trial.
        if (action.purpose === 'text' && (await featureRow(tx, 'check_reply')).source === 'provision')
          await tx.query("update ai_settings set checks='silent' where checks='on'");
        // A new key for the same model changes nothing about what was tested.
        if ((await versionsNow(tx)).model !== before) await endPasses(tx, workspace);
        await tx.query('delete from ai_sign_ins where expires_at<now() or id=$1', [action.signIn ?? null]);
        await audit(tx, workspace, actor, 'ai.connected', service.id, {
          after: { purpose: service.purpose, provider: service.provider, model: service.model },
        });
      });
      return view(actor, workspace);
    }
    case 'disconnect':
      await own(async (tx) => {
        await holdTopics(tx, workspace);
        const { rows } = await tx.query<{ id: string }>(
          'update ai_services set removed_at=now(),secret=null where purpose=$1 and removed_at is null returning id',
          [action.purpose],
        );
        if (!rows[0]) throw new ClientError(404, 'missing');
        // An agent that answers with a linked account does not notice.
        if (action.purpose === 'text' && (await featureRow(tx, 'agent_reply')).source === 'provision') {
          await tx.query('update ai_settings set automatic=false,updated_at=now() where automatic');
          await holdBack(tx);
          await endPasses(tx, workspace);
        }
        await audit(tx, workspace, actor, 'ai.disconnected', rows[0].id, {
          before: { purpose: action.purpose },
        });
      });
      return view(actor, workspace);
    case 'save':
      await own(async (tx) => {
        await holdTopics(tx, workspace);
        const before = await settingsOf(tx);
        if (!before?.agreed_at) throw new ClientError(409, 'aiNotConnected');
        const { rows } = await tx.query<{ purpose: Purpose }>(
          'select purpose from ai_services where removed_at is null',
        );
        const has = (purpose: Purpose) => rows.some((row) => row.purpose === purpose);
        if ((action.drafts || action.checks !== 'off') && !has('text'))
          throw new ClientError(409, 'aiNotConnected');
        if (action.voice && !has('speech')) throw new ClientError(409, 'aiSpeechMissing');
        if (action.checks === 'on' && before.checks !== 'on' && !(await measured(tx)))
          throw new ClientError(409, 'aiNotMeasured');
        await saveSettings(tx, workspace, actor, before, action);
      });
      return view(actor, workspace);
    case 'pause':
      await own(async (tx) => {
        // The first pause can come before anything else was ever set, when only an account is linked.
        if ((await tx.query("select 1 from linked_accounts where status<>'disconnected'")).rows.length)
          await tx.query('insert into ai_settings (workspace_id) values ($1) on conflict do nothing', [
            workspace,
          ]);
        const { rows } = await tx.query(
          `update ai_settings set paused_at=case when $1::boolean then coalesce(paused_at,now()) end,
             paused_by=case when $1::boolean then coalesce(paused_by,$2) end,updated_at=now() returning workspace_id`,
          [action.paused, actor],
        );
        if (!rows.length) throw new ClientError(409, 'aiNotConnected');
        if (action.paused) await holdBack(tx);
        await audit(tx, workspace, actor, action.paused ? 'ai.paused' : 'ai.resumed', workspace);
      });
      return view(actor, workspace);
    case 'limits':
      await own(async (tx) => {
        const before = await settingsOf(tx);
        if (!before) throw new ClientError(409, 'aiNotConnected');
        await tx.query(
          'update ai_settings set text_cap=$1,speech_cap=$2,updated_at=now() where workspace_id=$3',
          [action.textCap, action.speechMinutes * 60, workspace],
        );
        await audit(tx, workspace, actor, 'ai.limits', workspace, {
          before: { textCap: before.text_cap, speechMinutes: Math.round(before.speech_cap / 60) },
          after: { textCap: action.textCap, speechMinutes: action.speechMinutes },
        });
      });
      return view(actor, workspace);
    case 'sign-in': {
      const verifier = randomBytes(48).toString('base64url');
      const id = crypto.randomUUID();
      const secret = await seal(signInSeal(workspace, id), `verifier:${verifier}`);
      const home = await own(async (tx) => {
        await tx.query('insert into ai_sign_ins (workspace_id,id,user_id,secret) values ($1,$2,$3,$4)', [
          workspace,
          id,
          actor,
          secret,
        ]);
        return homeOf(tx);
      });
      const url = new URL('https://openrouter.ai/auth');
      url.searchParams.set('callback_url', `${home}/settings/ai?state=${id}`);
      url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
      url.searchParams.set('code_challenge_method', 'S256');
      return { url: url.href };
    }
    case 'signed-in': {
      const { rows } = await own((tx) =>
        tx.query<{ secret: string }>(
          'delete from ai_sign_ins where id=$1 and user_id=$2 and expires_at>now() returning secret',
          [action.state, actor],
        ),
      );
      const known = rows[0] && (await open(signInSeal(workspace, action.state), rows[0].secret));
      if (!known?.startsWith('verifier:')) throw new ClientError(409, 'aiSignIn');
      const reply = await guardedFetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: action.code,
          code_verifier: known.slice('verifier:'.length),
          code_challenge_method: 'S256',
        }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      const given = z.object({ key: z.string().min(8) }).safeParse(await reply?.json().catch(() => null));
      if (!reply?.ok || !given.success) throw new ClientError(409, 'aiSignIn');
      const id = crypto.randomUUID();
      const secret = await seal(signInSeal(workspace, id), `key:${given.data.key}`);
      await own((tx) =>
        tx.query('insert into ai_sign_ins (workspace_id,id,user_id,secret) values ($1,$2,$3,$4)', [
          workspace,
          id,
          actor,
          secret,
        ]),
      );
      return { signIn: id, models: await modelsFor('openrouter', null, given.data.key, 'text') };
    }
  }
}

async function saveSettings(
  tx: Transaction,
  workspace: string,
  actor: string,
  before: AiSettings,
  next: Extract<AiAction, { action: 'save' }>,
) {
  await tx.query(
    `update ai_settings set drafts=$1,automatic=automatic and $1,voice=$2,checks=$3,arabic=coalesce($4,arabic),
       text_cap=$5,speech_cap=$6,updated_at=now()`,
    [next.drafts, next.voice, next.checks, next.arabic ?? null, next.textCap, next.speechMinutes * 60],
  );
  if (!next.drafts) await holdBack(tx);
  await audit(tx, workspace, actor, 'ai.settings', workspace, {
    before: {
      drafts: before.drafts,
      voice: before.voice,
      checks: before.checks,
      textCap: before.text_cap,
      speechMinutes: Math.round(before.speech_cap / 60),
    },
    after: {
      drafts: next.drafts,
      voice: next.voice,
      checks: next.checks,
      textCap: next.textCap,
      speechMinutes: next.speechMinutes,
    },
  });
}
