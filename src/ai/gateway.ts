import {
  APICallError,
  generateText,
  type JSONValue,
  type LanguageModel,
  NoObjectGeneratedError,
  NoTranscriptGeneratedError,
  Output,
  RetryError,
  transcribe,
} from 'ai';
import { z } from 'zod';
import { scoped, type Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import { open } from '../vault.ts';
import { type FeatureId, featureRow, featureUsability } from './features.ts';
import type { Dialect } from './greeting.ts';
import { credentialFor, type AccountCredential, type Usable } from './linked/credentials.ts';
import { cliCall, workspaceCliProfile, type CliProvider } from './linked/cli.ts';
import { modelForKey, type GatewayProvider } from './linked/gateways.ts';
import {
  billing,
  LinkedFailure,
  sessionFor,
  textModel as linkedTextModel,
  transcribe as linkedTranscribe,
} from './linked/opencode.ts';
import {
  isCliProvider,
  linkedProviderIds,
  providersAfter,
  sdkReasoning,
  type Effort,
  type LinkedProviderId,
} from './linked/providers.ts';
import { platformCredentialFor } from './platform/credentials.ts';
import {
  effectivePool,
  platformDefaultModel,
  platformRoute,
  platformUsability,
  type Route as PlatformRoute,
} from './platform/routing.ts';
import { type Purpose, type Service, speechModel, textModel, textOptions } from './providers.ts';
import { planStops } from '../platform/usage.ts';

// The library would print a provider's warnings, which can quote what was sent.
globalThis.AI_SDK_LOG_WARNINGS = false;

export type Operation =
  'test' | 'draft' | 'preview' | 'transcript' | 'check' | 'calibration' | 'agent' | 'agent-test';
export type AiSettings = {
  drafts: boolean;
  voice: boolean;
  checks: 'off' | 'silent' | 'on';
  /** Used until the business publishes an agent profile, which has a dialect of its own. */
  arabic: Extract<Dialect, 'egyptian' | 'standard'>;
  automatic: boolean;
  text_cap: number;
  speech_cap: number;
  paused_at: Date | null;
  agreed_at: Date | null;
};
export type ActiveService = Service & { secret: string };

/** Answers that mean the service itself is in trouble, where a second service may still help. */
const outages = ['aiTimeout', 'aiUnavailable'];
/** After this many failures in a row nobody waits on a dead service again until a minute has passed. */
const breaker = 4;
const maxOutput = 8000;

export const settingsOf = async (tx: Transaction) =>
  (
    await tx.query<AiSettings>(
      'select drafts,voice,checks,arabic,automatic,text_cap,speech_cap,paused_at,agreed_at from ai_settings',
    )
  ).rows[0];

export const serviceFields = 'id,purpose,provider,endpoint,model,enforces_schema';
const serviceFor = async (tx: Transaction, purpose: Purpose) =>
  (
    await tx.query<ActiveService>(
      `select ${serviceFields},secret from ai_services where purpose=$1 and removed_at is null`,
      [purpose],
    )
  ).rows[0];

export const sealFor = (workspace: string, service: string) => `ai:${workspace}:${service}`;

/** Use so far this calendar month. Work under way counts at its estimate, so two calls cannot share the last of a budget. */
export const usedThisMonth = async (tx: Transaction, workspace: string) =>
  (
    await tx.query<{ tokens: number; seconds: number }>(
      `select coalesce(sum(u.input_tokens+u.output_tokens),0)::float8 tokens,coalesce(sum(u.audio_seconds),0)::float8 seconds
       from ai_usage u join workspaces w on w.id=u.workspace_id where u.workspace_id=$1
         and u.started_at>=date_trunc('month',now() at time zone w.time_zone) at time zone w.time_zone
         and (u.state<>'open' or u.started_at>now()-interval '10 minutes')`,
      [workspace],
    )
  ).rows[0];

/** Asking again does not help while one of these stands. */
export const lasting = [
  'aiBudget',
  'aiKey',
  'aiPaused',
  'aiHeld',
  'aiOff',
  'aiNotConnected',
  'aiModel',
  'aiCredit',
  'planAi',
  'planEnded',
];

type Need = { operation: Operation; subject?: string; tokens?: number; seconds?: number };

/** Takes the estimate out of the budget first. Refuses with a reason staff can act on. */
function reserve(workspace: string, purpose: Purpose, need: Need) {
  return scoped('', workspace, async (tx) => {
    const settings = await settingsOf(tx);
    if (!settings?.agreed_at) throw new ClientError(409, 'aiOff');
    if (settings.paused_at) throw new ClientError(409, 'aiPaused');
    const { rows: held } = await tx.query("select 1 from service_pauses where target='ai'");
    if (held.length) throw new ClientError(409, 'aiHeld');
    const service = await serviceFor(tx, purpose);
    if (!service) throw new ClientError(409, 'aiNotConnected');
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230027))', [workspace]);
    const stopped = need.operation !== 'test' && (await planStops(tx, workspace, 'ai'));
    if (stopped) throw new ClientError(409, stopped);
    const used = await usedThisMonth(tx, workspace);
    if (
      used.tokens + (need.tokens ?? 0) > settings.text_cap ||
      used.seconds + (need.seconds ?? 0) > settings.speech_cap
    )
      throw new ClientError(409, 'aiBudget');
    const { rows: recent } = await tx.query<{ state: string; failure: string | null; fresh: boolean }>(
      `select state,failure,finished_at>now()-interval '1 minute' fresh from ai_usage
       where service_id=$1 and finished_at>now()-interval '10 minutes' order by finished_at desc limit ${breaker}`,
      [service.id],
    );
    if (
      recent.length === breaker &&
      recent[0].fresh &&
      recent.every(({ state, failure }) => state === 'failed' && outages.includes(failure ?? ''))
    )
      throw new ClientError(503, 'aiUnavailable');
    const { rows } = await tx.query<{ id: string }>(
      `insert into ai_usage (workspace_id,service_id,operation,subject,input_tokens,audio_seconds)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [workspace, service.id, need.operation, need.subject ?? null, need.tokens ?? 0, need.seconds ?? 0],
    );
    return { service, usage: rows[0].id };
  });
}

type Used = { input?: number; output?: number; seconds?: number };
const settle = (workspace: string, id: string, used: Used, failure: string | null = null) =>
  scoped('', workspace, (tx) =>
    tx.query(
      `update ai_usage set state=$2,failure=$3,finished_at=now(),input_tokens=coalesce($4,input_tokens),
         output_tokens=coalesce($5,output_tokens),audio_seconds=coalesce($6,audio_seconds) where id=$1 and state='open'`,
      [
        id,
        failure ? 'failed' : 'done',
        failure,
        used.input ?? null,
        used.output ?? null,
        used.seconds ?? null,
      ],
    ),
  );

/** One short code for every way a service can let us down. The provider's own words never leave this file. */
export function failureCode(error: unknown): string {
  if (error instanceof ClientError) return error.code;
  if (RetryError.isInstance(error)) return failureCode(error.lastError);
  if (APICallError.isInstance(error)) {
    const { statusCode: status } = error;
    if (status === 401 || status === 403) return 'aiKey';
    if (status === 402) return 'aiCredit';
    if (status === 404) return 'aiModel';
    if (status === 429) return 'aiBusy';
    if (status && status >= 400 && status < 500) return 'aiRefused';
    return failureCode(error.cause) === 'aiTimeout' ? 'aiTimeout' : 'aiUnavailable';
  }
  if (NoObjectGeneratedError.isInstance(error))
    return error.finishReason === 'content-filter' ? 'aiRefused' : 'aiUnclear';
  if (NoTranscriptGeneratedError.isInstance(error)) return 'aiNoWords';
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) return 'aiTimeout';
  return 'aiUnavailable';
}

export class AiFailure extends ClientError {
  constructor(code: string) {
    super(code === 'aiTimeout' ? 504 : code === 'aiBusy' ? 503 : 502, code);
  }
}

/** A service that turned the request away did no work. One that went quiet may still charge for it. */
export const spent = (code: string): Used =>
  [...outages, 'aiUnclear', 'aiNoWords'].includes(code) ? {} : { input: 0, seconds: 0 };
/** Arabic takes up to about one token for every two characters. */
export const estimate = (...parts: string[]) =>
  Math.ceil(parts.reduce((sum, part) => sum + part.length, 0) / 2);

const json = (text: string) => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new AiFailure('aiUnclear');
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    throw new AiFailure('aiUnclear');
  }
};

/**
 * One question with no tools attached, so nothing in a customer's message can make the model act.
 * A service that cannot promise the shape of its answer is told the shape and its answer is checked here.
 */
export async function answer<T>(
  service: ActiveService,
  key: string,
  { system, prompt, schema }: { system: string; prompt: string; schema: z.ZodType<T> },
  timeout: number,
) {
  const shared = {
    model: textModel(service, key),
    prompt,
    abortSignal: AbortSignal.timeout(timeout),
    maxRetries: 1,
    maxOutputTokens: maxOutput,
    providerOptions: textOptions as Record<string, Record<string, JSONValue>>,
  };
  if (service.enforces_schema) {
    const result = await generateText({ ...shared, system, output: Output.object({ schema }) });
    return { value: result.output as T, usage: result.usage };
  }
  const shape = JSON.stringify(z.toJSONSchema(schema));
  const result = await generateText({
    ...shared,
    system: `${system}\n\nAnswer with one JSON object and nothing else. It must match this schema:\n${shape}`,
  });
  if (result.finishReason === 'content-filter') throw new AiFailure('aiRefused');
  const parsed = schema.safeParse(json(result.text));
  if (!parsed.success) throw new AiFailure('aiUnclear');
  return { value: parsed.data, usage: result.usage };
}

type Question<T> = { system: string; prompt: string; schema: z.ZodType<T> };
export type AskNeed = {
  feature: FeatureId;
  operation: Exclude<Operation, 'transcript'>;
  subject?: string;
  timeout?: number;
  alone?: boolean;
};
export type AskAnswer<T> = { value: T; service: string | null };

/** Our provision pool, unchanged: text first, then backup on an outage, with its caps and plan counting. */
export async function provisionAsk<T>(
  workspace: string,
  need: AskNeed,
  question: Question<T>,
): Promise<AskAnswer<T>> {
  const tokens = estimate(question.system, question.prompt) + 1000;
  const turn = async (purpose: Purpose) => {
    const { service, usage } = await reserve(workspace, purpose, { ...need, tokens });
    try {
      const key = await open(sealFor(workspace, service.id), service.secret);
      const result = await answer(service, key, question, need.timeout ?? 40_000);
      await settle(workspace, usage, {
        input: result.usage.inputTokens,
        output: result.usage.outputTokens,
      });
      return { value: result.value, service: service.id };
    } catch (error) {
      const code = failureCode(error);
      await settle(workspace, usage, spent(code), code);
      throw new AiFailure(code);
    }
  };
  try {
    return await turn('text');
  } catch (error) {
    if (need.alone || !(error instanceof ClientError) || !outages.includes(error.code)) throw error;
    try {
      return await turn('backup');
    } catch (second) {
      if (second instanceof ClientError && second.code === 'aiNotConnected') throw error;
      throw second;
    }
  }
}

/** Quota, entitlement and outage codes a linked failure may hand to the next pool; see docs/OPENCODE.md. */
const fallbackCodes = [
  'aiTimeout',
  'aiUnavailable',
  'aiBusy',
  'aiCredit',
  'aiModel',
  'aiKey',
  'aiNotConnected',
];

type ModelRef = { id: string; tier: 'go' | 'console' | 'free' | 'api' | 'cli'; audio: boolean };
type AccountRef = {
  accountId: string;
  pool: 'platform' | 'own';
  provider: string;
  credentialKind: 'api_key' | 'oauth' | 'cli';
  secret: string;
  tier: ModelRef['tier'];
  audio: boolean;
};
type LinkedPlan = {
  kind: 'linked';
  source: string;
  model: ModelRef;
  effort: Effort | null;
  accounts: AccountRef[];
};
type OwnRoute = { kind: 'provision' } | LinkedPlan | { kind: 'unusable'; source: string; reason: string };
type AccountRow = {
  id: string;
  secret: string;
  credential_kind: 'api_key' | 'oauth' | 'cli';
  tier: ModelRef['tier'];
  audio: boolean;
};

async function platformAccounts(tx: Transaction, provider: string, modelId: string): Promise<AccountRef[]> {
  const { rows } = await tx.query<AccountRow>(
    `select a.id,a.secret,a.credential_kind,m.tier,coalesce(m.audio,false) audio
     from platform_ai_accounts a join platform_ai_models m on m.account_id=a.id and m.model_id=$2
     where a.provider=$1 and a.status='active' and a.paused_at is null and a.secret is not null
     order by a.priority,a.connected_at,a.id`,
    [provider, modelId],
  );
  return rows.map((row) => ({
    accountId: row.id,
    pool: 'platform' as const,
    provider,
    credentialKind: row.credential_kind,
    secret: row.secret,
    tier: row.tier,
    audio: row.audio,
  }));
}

async function ownAccounts(tx: Transaction, provider: string, modelId: string): Promise<AccountRef[]> {
  const { rows } = await tx.query<AccountRow>(
    `select a.id,a.secret,a.credential_kind,m.tier,coalesce(m.audio,false) audio
     from linked_accounts a join linked_account_models m on m.workspace_id=a.workspace_id and m.account_id=a.id and m.model_id=$2
     where a.provider=$1 and a.status='active' and a.paused_at is null and a.secret is not null
     order by a.priority,a.connected_at,a.id`,
    [provider, modelId],
  );
  return rows.map((row) => ({
    accountId: row.id,
    pool: 'own' as const,
    provider,
    credentialKind: row.credential_kind,
    secret: row.secret,
    tier: row.tier,
    audio: row.audio,
  }));
}

/** The workspace's own pool route for one feature: provision, a linked provider's accounts, or why it cannot run. */
async function resolveOwnRoute(tx: Transaction, workspace: string, feature: FeatureId): Promise<OwnRoute> {
  const row = await featureRow(tx, feature);
  if (row.source === 'provision') {
    const state = await featureUsability(tx, row);
    return state.usable
      ? { kind: 'provision' }
      : { kind: 'unusable', source: 'provision', reason: state.reason ?? 'aiOff' };
  }
  // A linked account has no caps and no share of the plan, but what the operator stopped is stopped here as well.
  const { rows: held } = await tx.query("select 1 from service_pauses where target='ai'");
  if (held.length) throw new ClientError(409, 'aiHeld');
  if ((await planStops(tx, workspace, 'ai')) === 'planEnded') throw new ClientError(409, 'planEnded');
  const state = await featureUsability(tx, row);
  if (!state.usable) return { kind: 'unusable', source: row.source, reason: state.reason ?? 'aiModel' };
  if (!row.model_id) return { kind: 'unusable', source: row.source, reason: 'aiModel' };
  const accounts = await ownAccounts(tx, row.source, row.model_id);
  if (!accounts.length) return { kind: 'unusable', source: row.source, reason: 'aiModel' };
  return {
    kind: 'linked',
    source: row.source,
    model: { id: row.model_id, tier: accounts[0].tier, audio: accounts[0].audio },
    effort: row.effort,
    accounts,
  };
}

/** Whether a linked failure may retry once through our provision pool: the workspace switch is off by default. */
async function fallbackAllowed(workspace: string, code: string) {
  if (!fallbackCodes.includes(code)) return false;
  return scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ fallback: boolean }>('select fallback from ai_linked_settings');
    return rows[0]?.fallback === true;
  });
}

function linkedFailureCode(error: unknown, tier: string): string {
  if (error instanceof ClientError) return error.code;
  if (error instanceof LinkedFailure) {
    const byCode: Record<string, string> = {
      key: 'aiKey',
      auth: 'aiKey',
      reconnect: 'aiKey',
      busy: 'aiBusy',
      rate: 'aiBusy',
      credit: 'aiCredit',
      model: 'aiModel',
      timeout: 'aiTimeout',
      refused: 'aiRefused',
      unclear: 'aiUnclear',
      no_words: 'aiNoWords',
      unavailable: 'aiUnavailable',
      unreachable: 'aiUnavailable',
    };
    if (byCode[error.code]) return byCode[error.code];
    if (error.status === 401 || error.status === 403) return 'aiKey';
    if (error.status === 402) return 'aiCredit';
    if (error.status === 429) return 'aiBusy';
    if (error.status === 404) return 'aiModel';
    if (error.status === 504) return 'aiTimeout';
    return 'aiUnavailable';
  }
  if (RetryError.isInstance(error)) return linkedFailureCode(error.lastError, tier);
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401) return 'aiKey';
    if (status === 402) return 'aiCredit';
    if (status === 429) return 'aiBusy';
    if (status === 404) return 'aiModel';
    // "Model X isn't included in OpenCode Go" answers 400 on the Go base; other 400s are bad input.
    if (status === 400) {
      const words = `${error.responseBody ?? ''} ${error.message ?? ''}`;
      return /included in OpenCode Go|isn't included|is not included/i.test(words) ? 'aiModel' : 'aiRefused';
    }
    if (status === 403) {
      const words = `${error.responseBody ?? ''} ${error.message ?? ''}`;
      return /permission_error|isn't included|not included|disabled|entitlement/i.test(words)
        ? 'aiModel'
        : 'aiRefused';
    }
    if (status && status >= 400 && status < 500) return 'aiRefused';
    return failureCode(error) === 'aiTimeout' ? 'aiTimeout' : 'aiUnavailable';
  }
  if (NoObjectGeneratedError.isInstance(error))
    return error.finishReason === 'content-filter' ? 'aiRefused' : 'aiUnclear';
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) return 'aiTimeout';
  return 'aiUnavailable';
}

function linkedHttpCode(status: number): string {
  if (status === 401) return 'aiKey';
  if (status === 402) return 'aiCredit';
  if (status === 429) return 'aiBusy';
  if (status === 404) return 'aiModel';
  // A disabled model, a model outside Go, or an audio request the model refuses.
  if (status === 400 || status === 403) return 'aiModel';
  if (status === 0 || status >= 500) return 'aiUnavailable';
  return 'aiRefused';
}

type LinkedSettle = {
  state: 'done' | 'failed';
  failure?: string | null;
  input?: number;
  output?: number;
  seconds?: number;
  cost?: number | null;
  listCost?: number | null;
  allowance?: number | null;
  billingSource?: string | null;
};

const settleLinked = (workspace: string, id: string, used: LinkedSettle) =>
  scoped('', workspace, (tx) =>
    tx.query(
      `update linked_usage set state=$2,failure=$3,finished_at=now(),input_tokens=coalesce($4,input_tokens),
         output_tokens=coalesce($5,output_tokens),audio_seconds=coalesce($6,audio_seconds),cost=coalesce($7,cost),
         list_cost=coalesce($8,list_cost),allowance=coalesce($9,allowance),billing_source=coalesce($10,billing_source)
       where id=$1 and state='open'`,
      [
        id,
        used.state,
        used.failure ?? null,
        used.input ?? null,
        used.output ?? null,
        used.seconds ?? null,
        used.cost ?? null,
        used.listCost ?? null,
        used.allowance ?? null,
        used.billingSource ?? null,
      ],
    ),
  );

/** Only the credential that was refused ends. Another one may have taken its place meanwhile. */
const markNeedsReconnect = (workspace: string, account: AccountRef, secret: string) =>
  scoped('', workspace, (tx) =>
    tx.query(
      account.pool === 'platform'
        ? "update platform_ai_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2"
        : "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
      [account.accountId, secret],
    ),
  );

async function openLinkedUsage(workspace: string, account: AccountRef, model: ModelRef, feature: FeatureId) {
  return scoped('', workspace, async (tx) => {
    const { rows: recent } = await tx.query<{ state: string; failure: string | null; fresh: boolean }>(
      `select state,failure,finished_at>now()-interval '1 minute' fresh from linked_usage
       where account_id=$1 and model_id=$2 and finished_at>now()-interval '10 minutes'
       order by finished_at desc limit ${breaker}`,
      [account.accountId, model.id],
    );
    if (
      recent.length === breaker &&
      recent[0].fresh &&
      recent.every(({ state, failure }) => state === 'failed' && outages.includes(failure ?? ''))
    )
      throw new ClientError(503, 'aiUnavailable');
    const { rows } = await tx.query<{ id: string }>(
      `insert into linked_usage (workspace_id,account_id,feature,model_id,tier) values ($1,$2,$3,$4,$5) returning id`,
      [workspace, account.accountId, feature, model.id, model.tier],
    );
    return rows[0].id;
  });
}

/**
 * Platform-pool calls count against the client's plan and caps exactly like our provision pool: the estimate is
 * reserved in ai_usage first, the breaker is read from that account's recent rows, and settle closes it.
 */
async function reservePlatform(
  workspace: string,
  account: AccountRef,
  model: ModelRef,
  need: AskNeed,
  tokens: number,
) {
  return scoped('', workspace, async (tx) => {
    const settings = await settingsOf(tx);
    if (settings?.paused_at) throw new ClientError(409, 'aiPaused');
    const { rows: held } = await tx.query("select 1 from service_pauses where target='ai'");
    if (held.length) throw new ClientError(409, 'aiHeld');
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230027))', [workspace]);
    const stopped = need.operation !== 'test' && (await planStops(tx, workspace, 'ai'));
    if (stopped) throw new ClientError(409, stopped);
    const used = await usedThisMonth(tx, workspace);
    const textCap = settings?.text_cap ?? 2_000_000;
    const speechCap = settings?.speech_cap ?? 36_000;
    if (used.tokens + tokens > textCap || used.seconds > speechCap) throw new ClientError(409, 'aiBudget');
    const { rows: recent } = await tx.query<{ state: string; failure: string | null; fresh: boolean }>(
      `select state,failure,finished_at>now()-interval '1 minute' fresh from ai_usage
       where platform_account_id=$1 and finished_at>now()-interval '10 minutes' order by finished_at desc limit ${breaker}`,
      [account.accountId],
    );
    if (
      recent.length === breaker &&
      recent[0].fresh &&
      recent.every(({ state, failure }) => state === 'failed' && outages.includes(failure ?? ''))
    )
      throw new ClientError(503, 'aiUnavailable');
    const { rows } = await tx.query<{ id: string }>(
      `insert into ai_usage (workspace_id,platform_account_id,provider,operation,subject,input_tokens,audio_seconds)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [workspace, account.accountId, account.provider, need.operation, need.subject ?? null, tokens, 0],
    );
    void model;
    return rows[0].id;
  });
}

/** The model client for one linked account, provider by provider. CLI accounts never reach here: they use cliCall. */
function linkedModelFor(
  account: AccountRef,
  credential: AccountCredential,
  model: ModelRef,
  session: string,
): LanguageModel {
  if (account.provider === 'opencode') {
    if (credential.kind === 'cli') throw new LinkedFailure(401, 'key');
    return linkedTextModel(credential, model, session);
  }
  if (credential.kind !== 'api_key') throw new LinkedFailure(401, 'key');
  return modelForKey(account.provider as GatewayProvider, credential.key, model.id);
}

/** One question to a linked model, SDK or CLI. The shape is asked for in words and checked here. */
async function linkedAnswer<T>(
  account: AccountRef,
  credential: AccountCredential,
  model: ModelRef,
  effort: Effort | null,
  session: string,
  { system, prompt, schema }: Question<T>,
  timeout: number,
) {
  const shape = JSON.stringify(z.toJSONSchema(schema));
  const instruction = `${system}\n\nAnswer with one JSON object and nothing else. It must match this schema:\n${shape}`;
  if (isCliProvider(account.provider) && credential.kind === 'cli') {
    const result = await cliCall({
      provider: account.provider as CliProvider,
      profile: credential.profile,
      model: model.id,
      effort,
      system: instruction,
      prompt,
      timeoutMs: timeout,
    });
    if (/^\s*content[-_ ]?filter/i.test(result.text)) throw new AiFailure('aiRefused');
    const parsed = schema.safeParse(json(result.text));
    if (!parsed.success) throw new AiFailure('aiUnclear');
    return {
      value: parsed.data,
      usage: { inputTokens: result.input, outputTokens: result.output },
      raw: { prompt_tokens: result.input, completion_tokens: result.output },
    };
  }
  const reasoning = sdkReasoning(effort);
  const result = await generateText({
    model: linkedModelFor(account, credential, model, session),
    system: instruction,
    prompt,
    abortSignal: AbortSignal.timeout(timeout),
    maxRetries: 1,
    maxOutputTokens: maxOutput,
    ...(reasoning ? { reasoning } : {}),
  });
  if (result.finishReason === 'content-filter') throw new AiFailure('aiRefused');
  const parsed = schema.safeParse(json(result.text));
  if (!parsed.success) throw new AiFailure('aiUnclear');
  const usage = result.usage as unknown as { inputTokens?: number; outputTokens?: number; raw?: unknown };
  return { value: parsed.data, usage, raw: usage.raw };
}

/** One call through one linked account: platform pool in ai_usage, the workspace's own in linked_usage. */
async function accountTurn<T>(
  workspace: string,
  account: AccountRef,
  model: ModelRef,
  effort: Effort | null,
  need: AskNeed,
  question: Question<T>,
  tokens: number,
): Promise<AskAnswer<T>> {
  const usable =
    account.pool === 'platform'
      ? await platformCredentialFor({ id: account.accountId, secret: account.secret })
      : await credentialFor(workspace, {
          id: account.accountId,
          secret: account.secret,
          provider: account.provider,
        });
  const { credential, secret } = usable;
  const session = sessionFor(workspace, need.feature, need.subject ?? null);
  const usage =
    account.pool === 'platform'
      ? await reservePlatform(workspace, account, model, need, tokens)
      : await openLinkedUsage(workspace, account, model, need.feature);
  const timeout = need.timeout ?? (isCliProvider(account.provider) ? 60_000 : 40_000);
  try {
    const result = await linkedAnswer(account, credential, model, effort, session, question, timeout);
    if (account.pool === 'platform') {
      const bill = billing(result.raw);
      const input = bill.input || Number(result.usage.inputTokens ?? 0);
      const output = bill.output || Number(result.usage.outputTokens ?? 0);
      await settle(workspace, usage, { input, output });
    } else {
      const bill = billing(result.raw);
      const input = bill.input || Number(result.usage.inputTokens ?? 0);
      const output = bill.output || Number(result.usage.outputTokens ?? 0);
      await settleLinked(workspace, usage, {
        state: 'done',
        input,
        output,
        cost: bill.cost,
        listCost: bill.listCost,
        allowance: bill.allowance,
        billingSource: bill.billingSource,
      });
    }
    return { value: result.value, service: null };
  } catch (error) {
    const code = linkedFailureCode(error, model.tier);
    if (account.pool === 'platform') await settle(workspace, usage, spent(code), code);
    else await settleLinked(workspace, usage, { state: 'failed', failure: code });
    if (code === 'aiKey') await markNeedsReconnect(workspace, account, secret);
    throw new AiFailure(code);
  }
}

/** Tries the accounts of one provider in priority order; a non-fallback failure ends the attempt at once. */
async function accountsTurn<T>(
  workspace: string,
  accounts: AccountRef[],
  model: ModelRef,
  effort: Effort | null,
  need: AskNeed,
  question: Question<T>,
  tokens: number,
  chain: boolean,
): Promise<AskAnswer<T>> {
  let last: ClientError | null = null;
  for (const account of accounts) {
    try {
      return await accountTurn(workspace, account, model, effort, need, question, tokens);
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      if (!chain || !fallbackCodes.includes(error.code)) throw error;
      last = error;
    }
  }
  throw last ?? new ClientError(409, 'aiNotConnected');
}

type PlatformAttempt = {
  provider: LinkedProviderId;
  model: ModelRef;
  effort: Effort | null;
  accounts: AccountRef[];
};

/** Everything one platform-pool question may try: the chosen provider's accounts, then the other connected providers. */
async function platformPlan(workspace: string, feature: FeatureId, alone: boolean) {
  return scoped('', workspace, async (tx) => {
    if ((await effectivePool(tx)) !== 'platform') return null;
    const route = await platformRoute(tx, feature);
    if (!route) return null;
    const attempts: PlatformAttempt[] = [];
    const usable = await platformUsability(tx, route, feature);
    if (usable.usable) {
      const accounts = await platformAccounts(tx, route.provider, route.model_id);
      if (accounts.length)
        attempts.push({
          provider: route.provider,
          model: { id: route.model_id, tier: accounts[0].tier, audio: accounts[0].audio },
          effort: route.effort,
          accounts,
        });
    }
    if (!alone) {
      const after = providersAfter(route.provider);
      const before = linkedProviderIds.filter((id) => id !== route.provider && !after.includes(id));
      for (const provider of [...after, ...before] as LinkedProviderId[]) {
        const modelId = await platformDefaultModel(tx, provider);
        if (!modelId) continue;
        const accounts = await platformAccounts(tx, provider, modelId);
        if (!accounts.length) continue;
        attempts.push({
          provider,
          model: { id: modelId, tier: accounts[0].tier, audio: accounts[0].audio },
          effort: null,
          accounts,
        });
      }
    }
    return { route, attempts, usable };
  });
}

/** The workspace's own pool for one feature, used directly and as the platform pool's first fallback. */
async function ownAnswer<T>(
  workspace: string,
  need: AskNeed,
  question: Question<T>,
  resolved?: OwnRoute,
  asFallback = false,
): Promise<AskAnswer<T>> {
  const route =
    resolved ?? (await scoped('', workspace, (tx) => resolveOwnRoute(tx, workspace, need.feature)));
  const tokens = estimate(question.system, question.prompt) + 1000;
  if (route.kind === 'provision') return provisionAsk(workspace, need, question);
  if (route.kind === 'unusable') {
    const error = new ClientError(409, route.reason);
    // Reached as the platform pool's next step, our provision pool still counts even when the client's own row is off.
    if (asFallback) return provisionAsk(workspace, need, question);
    if (route.source !== 'provision' && !need.alone && (await fallbackAllowed(workspace, route.reason)))
      return provisionAsk(workspace, need, question);
    throw error;
  }
  const chain = !need.alone;
  try {
    return await accountsTurn(
      workspace,
      route.accounts,
      route.model,
      route.effort,
      need,
      question,
      tokens,
      chain,
    );
  } catch (error) {
    const code = error instanceof ClientError ? error.code : 'aiUnavailable';
    if (!chain || !(await fallbackAllowed(workspace, code))) throw error;
    // Next come the other providers this workspace linked itself, then our provision pool.
    const others = await scoped('', workspace, async (tx) => {
      const after = providersAfter(route.source);
      const before = linkedProviderIds.filter((id) => id !== route.source && !after.includes(id));
      const list: { provider: LinkedProviderId; accounts: AccountRef[]; model: ModelRef }[] = [];
      for (const provider of [...after, ...before] as LinkedProviderId[]) {
        const { rows } = await tx.query<{ model_id: string }>(
          `select m.model_id from linked_account_models m join linked_accounts a
             on a.workspace_id=m.workspace_id and a.id=m.account_id
           where a.provider=$1 and a.status='active' and a.paused_at is null
           order by a.priority,a.connected_at,a.id,m.featured desc,m.name,m.model_id limit 1`,
          [provider],
        );
        const modelId = rows[0]?.model_id;
        if (!modelId) continue;
        const accounts = await ownAccounts(tx, provider, modelId);
        if (accounts.length)
          list.push({
            provider,
            accounts,
            model: { id: modelId, tier: accounts[0].tier, audio: accounts[0].audio },
          });
      }
      return list;
    });
    for (const other of others) {
      try {
        return await accountsTurn(
          workspace,
          other.accounts,
          other.model,
          null,
          need,
          question,
          tokens,
          chain,
        );
      } catch (next) {
        if (!(next instanceof ClientError) || !fallbackCodes.includes(next.code)) throw next;
      }
    }
    return provisionAsk(workspace, need, question);
  }
}

/** One platform-pool attempt: its accounts in priority order, with fallback on eligible failures. */
async function platformAttempts<T>(
  workspace: string,
  attempts: PlatformAttempt[],
  need: AskNeed,
  question: Question<T>,
): Promise<AskAnswer<T>> {
  const tokens = estimate(question.system, question.prompt) + 1000;
  const chain = !need.alone;
  let first: ClientError | null = null;
  for (const attempt of attempts) {
    try {
      return await accountsTurn(
        workspace,
        attempt.accounts,
        attempt.model,
        attempt.effort,
        need,
        question,
        tokens,
        chain,
      );
    } catch (error) {
      if (!(error instanceof ClientError) || !chain || !fallbackCodes.includes(error.code)) throw error;
      first ??= error;
    }
  }
  throw first ?? new ClientError(409, 'aiNotConnected');
}

/**
 * Asks the workspace's chosen pool for one feature. When the operator's platform pool serves the workspace, its
 * accounts are tried by priority, then the other providers connected to the platform pool, then the workspace's own
 * pool and our provision pool. A test conversations run or accuracy run never falls back: another model would answer.
 */
export async function ask<T>(workspace: string, need: AskNeed, question: Question<T>): Promise<AskAnswer<T>> {
  const platform = await platformPlan(workspace, need.feature, !!need.alone);
  if (platform) {
    if (platform.attempts.length) {
      try {
        return await platformAttempts(workspace, platform.attempts, need, question);
      } catch (error) {
        if (!(error instanceof ClientError) || need.alone || !fallbackCodes.includes(error.code)) throw error;
        // The platform pool is out of reach: the workspace's own pool and then provision may still answer.
        try {
          return await ownAnswer(workspace, need, question, undefined, true);
        } catch (next) {
          // The workspace's own pool may simply not be set up; then the platform pool's own refusal is the answer.
          if (
            next instanceof ClientError &&
            ['aiOff', 'aiNotConnected', 'aiPaused', 'aiModel'].includes(next.code)
          )
            throw error;
          throw next;
        }
      }
    }
    // The platform pool is named but nothing connected can serve this feature: fall through when allowed.
    if (need.alone) throw new ClientError(409, platform.usable.reason ?? 'aiNotConnected');
    try {
      return await ownAnswer(workspace, need, question);
    } catch (error) {
      if (
        error instanceof ClientError &&
        ['aiOff', 'aiNotConnected', 'aiModel', 'aiPaused'].includes(error.code)
      )
        throw new ClientError(409, platform.usable.reason ?? 'aiNotConnected');
      throw error;
    }
  }
  return ownAnswer(workspace, need, question);
}

export type Heard = {
  text: string;
  language: string | null;
  seconds: number;
  service: string | null;
  /** The words may not be what was said, so a person has to confirm them. */
  guessed: boolean;
};

const hints = (provider: Service['provider'], names: string[]): Record<string, Record<string, JSONValue>> => {
  const keywords = names.slice(0, 40);
  if (provider === 'openai') return { openai: { languages: ['ar', 'en'], keywords } };
  if (provider === 'groq') return { groq: { prompt: keywords.join(', ').slice(0, 800) } };
  return {};
};

/** Voice notes are small Opus files. This many bytes a second keeps the estimate on the high side of the real length. */
const bytesPerSecond = 1500;

export async function hear(
  service: ActiveService,
  key: string,
  audio: Uint8Array,
  names: string[],
  timeout = 90_000,
) {
  return transcribe({
    model: speechModel(service, key),
    audio,
    providerOptions: hints(service.provider, names),
    abortSignal: AbortSignal.timeout(timeout),
    maxRetries: 1,
  });
}

/** Writes down one voice note with the provision pool's speech service. */
async function provisionListen(
  workspace: string,
  subject: string,
  audio: Uint8Array,
  names: string[],
): Promise<Heard> {
  const guess = Math.max(1, Math.ceil(audio.byteLength / bytesPerSecond));
  const { service, usage } = await reserve(workspace, 'speech', {
    operation: 'transcript',
    subject,
    seconds: guess,
  });
  try {
    const key = await open(sealFor(workspace, service.id), service.secret);
    const heard = await hear(service, key, audio, names);
    const seconds = Math.ceil(heard.durationInSeconds ?? guess);
    await settle(workspace, usage, { seconds });
    return {
      text: heard.text.trim(),
      language: heard.language ?? null,
      seconds,
      service: service.id,
      guessed: false,
    };
  } catch (error) {
    const code = failureCode(error);
    await settle(workspace, usage, spent(code), code);
    throw new AiFailure(code);
  }
}

/** Writes down one voice note with an audio-capable chat model of a linked account. */
async function linkedListen(
  workspace: string,
  route: LinkedPlan,
  subject: string,
  audio: Uint8Array,
): Promise<Heard> {
  const feature: FeatureId = 'transcribe_voice';
  const account = route.accounts[0];
  const { credential, secret } = await credentialFor(workspace, {
    id: account.accountId,
    secret: account.secret,
    provider: account.provider,
  });
  if (credential.kind === 'cli' || account.provider !== 'opencode') throw new AiFailure('aiModel');
  const session = sessionFor(workspace, feature, subject);
  const usage = await openLinkedUsage(workspace, account, route.model, feature);
  const guess = Math.max(1, Math.ceil(audio.byteLength / bytesPerSecond));
  try {
    const result = await linkedTranscribe(
      credential,
      { id: route.model.id, tier: route.model.tier === 'go' ? 'go' : 'console' },
      session,
      audio,
    );
    await settleLinked(workspace, usage, {
      state: 'done',
      input: result.usage.input,
      output: result.usage.output,
      seconds: guess,
      cost: result.usage.cost,
      listCost: result.usage.listCost,
      allowance: result.usage.allowance,
      billingSource: result.usage.billingSource,
    });
    return {
      text: result.text.trim(),
      language: null,
      seconds: guess,
      service: null,
      guessed: result.guessed,
    };
  } catch (error) {
    const code =
      error instanceof LinkedFailure
        ? linkedHttpCode(error.status)
        : linkedFailureCode(error, route.model.tier);
    await settleLinked(workspace, usage, { state: 'failed', failure: code });
    if (code === 'aiKey') await markNeedsReconnect(workspace, account, secret);
    throw new AiFailure(code);
  }
}

/** Writes down one voice note through the transcription feature's own pool, with the same fallback as before. */
export async function listen(
  workspace: string,
  subject: string,
  audio: Uint8Array,
  names: string[],
): Promise<Heard> {
  const route = await scoped('', workspace, (tx) => resolveOwnRoute(tx, workspace, 'transcribe_voice'));
  if (route.kind === 'provision') return provisionListen(workspace, subject, audio, names);
  if (route.kind === 'unusable') {
    const error = new ClientError(409, route.reason);
    if (route.source !== 'provision' && (await fallbackAllowed(workspace, route.reason)))
      return provisionListen(workspace, subject, audio, names);
    throw error;
  }
  try {
    return await linkedListen(workspace, route, subject, audio);
  } catch (error) {
    const code = error instanceof ClientError ? error.code : 'aiUnavailable';
    if (await fallbackAllowed(workspace, code)) return provisionListen(workspace, subject, audio, names);
    throw error;
  }
}

export { workspaceCliProfile };
export type { PlatformRoute, Usable };
