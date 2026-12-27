import {
  APICallError,
  generateText,
  type JSONValue,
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
import { credentialFor, type Usable } from './linked/credentials.ts';
import {
  billing,
  LinkedFailure,
  sessionFor,
  textModel as linkedTextModel,
  transcribe as linkedTranscribe,
} from './linked/opencode.ts';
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

/** Quota, entitlement and outage codes a linked failure may hand to the provision pool; see docs/OPENCODE.md. */
const fallbackCodes = [
  'aiTimeout',
  'aiUnavailable',
  'aiBusy',
  'aiCredit',
  'aiModel',
  'aiKey',
  'aiNotConnected',
];

type LinkedRoute = {
  kind: 'linked';
  source: string;
  accountId: string;
  accountSecret: string;
  model: { id: string; tier: 'go' | 'console' | 'free'; audio: boolean };
};
type Route = { kind: 'provision' } | LinkedRoute | { kind: 'unusable'; source: string; reason: string };

async function resolveRoute(tx: Transaction, workspace: string, feature: FeatureId): Promise<Route> {
  const row = await featureRow(tx, feature);
  // A linked account has no caps and no share of the plan, but what the operator stopped is stopped here as well.
  if (row.source !== 'provision') {
    const { rows: held } = await tx.query("select 1 from service_pauses where target='ai'");
    if (held.length) throw new ClientError(409, 'aiHeld');
    if ((await planStops(tx, workspace, 'ai')) === 'planEnded') throw new ClientError(409, 'planEnded');
  }
  const state = await featureUsability(tx, row);
  if (!state.usable) return { kind: 'unusable', source: row.source, reason: state.reason ?? 'aiOff' };
  if (row.source === 'provision') return { kind: 'provision' };
  const account = (
    await tx.query<{ id: string; secret: string }>(
      'select id,secret from linked_accounts where provider=$1 and status=$2 and secret is not null',
      [row.source, 'active'],
    )
  ).rows[0];
  const model = account
    ? (
        await tx.query<{ model_id: string; tier: 'go' | 'console' | 'free'; audio: boolean }>(
          'select model_id,tier,audio from linked_account_models where account_id=$1 and model_id=$2',
          [account.id, row.model_id],
        )
      ).rows[0]
    : undefined;
  if (!account || !model) return { kind: 'unusable', source: row.source, reason: 'aiModel' };
  return {
    kind: 'linked',
    source: row.source,
    accountId: account.id,
    accountSecret: account.secret,
    model: { id: model.model_id, tier: model.tier, audio: model.audio },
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
const markNeedsReconnect = (workspace: string, { accountId }: LinkedRoute, secret: string) =>
  scoped('', workspace, (tx) =>
    tx.query(
      "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
      [accountId, secret],
    ),
  );

async function openLinkedUsage(workspace: string, route: LinkedRoute, feature: FeatureId) {
  return scoped('', workspace, async (tx) => {
    const { rows: recent } = await tx.query<{ state: string; failure: string | null; fresh: boolean }>(
      `select state,failure,finished_at>now()-interval '1 minute' fresh from linked_usage
       where account_id=$1 and model_id=$2 and finished_at>now()-interval '10 minutes'
       order by finished_at desc limit ${breaker}`,
      [route.accountId, route.model.id],
    );
    if (
      recent.length === breaker &&
      recent[0].fresh &&
      recent.every(({ state, failure }) => state === 'failed' && outages.includes(failure ?? ''))
    )
      throw new ClientError(503, 'aiUnavailable');
    const { rows } = await tx.query<{ id: string }>(
      `insert into linked_usage (workspace_id,account_id,feature,model_id,tier) values ($1,$2,$3,$4,$5) returning id`,
      [workspace, route.accountId, feature, route.model.id, route.model.tier],
    );
    return rows[0].id;
  });
}

/** One question to a linked OpenCode model. The shape is asked for in words and checked here. */
async function linkedAnswer<T>(
  credential: Usable['credential'],
  model: { id: string; tier: 'go' | 'console' | 'free' },
  session: string,
  { system, prompt, schema }: Question<T>,
  timeout: number,
) {
  const shape = JSON.stringify(z.toJSONSchema(schema));
  const result = await generateText({
    model: linkedTextModel(credential, model, session),
    system: `${system}\n\nAnswer with one JSON object and nothing else. It must match this schema:\n${shape}`,
    prompt,
    abortSignal: AbortSignal.timeout(timeout),
    maxRetries: 1,
    maxOutputTokens: maxOutput,
  });
  if (result.finishReason === 'content-filter') throw new AiFailure('aiRefused');
  const parsed = schema.safeParse(json(result.text));
  if (!parsed.success) throw new AiFailure('aiUnclear');
  const usage = result.usage as unknown as { inputTokens?: number; outputTokens?: number; raw?: unknown };
  return { value: parsed.data, usage, raw: usage.raw };
}

/** One call through a linked account, recorded against its feature; no provision caps or plan counting apply. */
async function linkedTurn<T>(
  workspace: string,
  route: LinkedRoute,
  need: AskNeed,
  question: Question<T>,
): Promise<AskAnswer<T>> {
  const { credential, secret } = await credentialFor(workspace, {
    id: route.accountId,
    secret: route.accountSecret,
  });
  const session = sessionFor(workspace, need.feature, need.subject ?? null);
  const usage = await openLinkedUsage(workspace, route, need.feature);
  try {
    const result = await linkedAnswer(credential, route.model, session, question, need.timeout ?? 40_000);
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
    return { value: result.value, service: null };
  } catch (error) {
    const code = linkedFailureCode(error, route.model.tier);
    await settleLinked(workspace, usage, { state: 'failed', failure: code });
    if (code === 'aiKey') await markNeedsReconnect(workspace, route, secret);
    throw new AiFailure(code);
  }
}

/**
 * Asks the workspace's chosen pool for one feature. A linked failure retries once through provision when enabled, but never
 * when nobody reads the answer first or when the model itself is being tested: another model would be answering.
 */
export async function ask<T>(workspace: string, need: AskNeed, question: Question<T>): Promise<AskAnswer<T>> {
  const route = await scoped('', workspace, (tx) => resolveRoute(tx, workspace, need.feature));
  if (route.kind === 'provision') return provisionAsk(workspace, need, question);
  if (route.kind === 'unusable') {
    const error = new ClientError(409, route.reason);
    if (route.source !== 'provision' && !need.alone && (await fallbackAllowed(workspace, route.reason)))
      return provisionAsk(workspace, need, question);
    throw error;
  }
  try {
    return await linkedTurn(workspace, route, need, question);
  } catch (error) {
    const code = error instanceof ClientError ? error.code : 'aiUnavailable';
    if (!need.alone && (await fallbackAllowed(workspace, code)))
      return provisionAsk(workspace, need, question);
    throw error;
  }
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
  route: LinkedRoute,
  subject: string,
  audio: Uint8Array,
): Promise<Heard> {
  const feature: FeatureId = 'transcribe_voice';
  const { credential, secret } = await credentialFor(workspace, {
    id: route.accountId,
    secret: route.accountSecret,
  });
  const session = sessionFor(workspace, feature, subject);
  const usage = await openLinkedUsage(workspace, route, feature);
  const guess = Math.max(1, Math.ceil(audio.byteLength / bytesPerSecond));
  try {
    const result = await linkedTranscribe(
      credential,
      { id: route.model.id, tier: route.model.tier },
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
    if (code === 'aiKey') await markNeedsReconnect(workspace, route, secret);
    throw new AiFailure(code);
  }
}

/** Writes down one voice note through the transcription feature's chosen pool, with the same fallback as text. */
export async function listen(
  workspace: string,
  subject: string,
  audio: Uint8Array,
  names: string[],
): Promise<Heard> {
  const route = await scoped('', workspace, (tx) => resolveRoute(tx, workspace, 'transcribe_voice'));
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
