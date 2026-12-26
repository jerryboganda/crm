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
import type { Dialect } from './greeting.ts';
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

const allows: Record<Operation, (settings: AiSettings) => boolean> = {
  test: () => true,
  draft: ({ drafts }) => drafts,
  // An owner tries the agent before customers or staff see anything of it.
  preview: () => true,
  transcript: ({ voice }) => voice,
  check: ({ checks }) => checks !== 'off',
  calibration: () => true,
  agent: ({ drafts }) => drafts,
  // The agent has to pass before anybody switches it on.
  'agent-test': () => true,
};

type Need = { operation: Operation; subject?: string; tokens?: number; seconds?: number };

/** Takes the estimate out of the budget first. Refuses with a reason staff can act on. */
function reserve(workspace: string, purpose: Purpose, need: Need) {
  return scoped('', workspace, async (tx) => {
    const settings = await settingsOf(tx);
    if (!settings?.agreed_at || !allows[need.operation](settings)) throw new ClientError(409, 'aiOff');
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

/** Asks the client's text service, then their second one if the first is out of order. `alone` measures one service. */
export async function ask<T>(
  workspace: string,
  need: { operation: Exclude<Operation, 'transcript'>; subject?: string; timeout?: number; alone?: boolean },
  question: Question<T>,
) {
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

export type Heard = { text: string; language: string | null; seconds: number; service: string };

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

/** Writes down one voice note with the client's speech service. */
export async function listen(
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
    return { text: heard.text.trim(), language: heard.language ?? null, seconds, service: service.id };
  } catch (error) {
    const code = failureCode(error);
    await settle(workspace, usage, spent(code), code);
    throw new AiFailure(code);
  }
}
