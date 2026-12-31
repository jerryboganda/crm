import { createHash } from 'node:crypto';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { guardedFetch } from '../fetch.ts';

/**
 * OpenCode account and inference adapter. The wire format was verified live on 26 December 2026; see the spike log
 * in docs/OPENCODE.md. Console (pay-as-you-go and free) models live at /inference; Go subscription models at
 * /inference/go. The Console device flow is the one the official @opencode/console CLI uses.
 */
export const providerId = 'opencode';
export const providerName = 'OpenCode';
export const clientId = 'opencode-console-cli';
const userAgent = 'SalesWorkspace/0.1 (linked AI account)';

/**
 * Free-tier chat models are documented as available only from inside OpenCode, and the spike showed them
 * unusable in practice: direct calls with the owner's sign-in token and relay calls through the signed-in
 * OpenCode server kept answering HTTP 429 "Free usage limit reached" before and after the reset estimate.
 * The owner's decision rule therefore ships Console pay-as-you-go + Go only, with no relay. `free` stays as a
 * tier name for the catalogue parser and usage rows; free models are dropped on sync while this is false.
 */
export const freeModels = false;

export type Tier = 'go' | 'console' | 'free' | 'api' | 'cli';

export type StoredCredential =
  | { kind: 'api_key'; key: string }
  | { kind: 'oauth'; access: string; refresh: string; expires: number; orgId: string | null };

export type LinkedModel = {
  id: string;
  tier: Tier;
  audio: boolean;
  name: string;
  featured: boolean;
  contextLimit: number | null;
  inputPrice: number | null;
  outputPrice: number | null;
  metadata: Record<string, unknown>;
};

export type Meter = { status: string; percent: number; resetsAt: string | null };
export type Meters = { rolling: Meter | null; weekly: Meter | null; monthly: Meter | null };

export type Billing = {
  input: number;
  output: number;
  cost: number | null;
  listCost: number | null;
  allowance: number | null;
  billingSource: string | null;
};

/** A refusal from OpenCode itself, kept as its HTTP status and machine-readable code so callers can map it. */
export class LinkedFailure extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message = '') {
    super(message);
    this.name = 'LinkedFailure';
    this.status = status;
    this.code = code;
  }
}

function record(value: unknown): Record<string, any> {
  return (value && typeof value === 'object' ? value : {}) as Record<string, any>;
}

function numberOrNull(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

export function origin(): string {
  return (process.env.CRM_OPENCODE_URL?.trim() || 'https://opencode.ai').replace(/\/+$/, '');
}

function authHeaders(credential: StoredCredential): Record<string, string> {
  if (credential.kind === 'api_key') return { authorization: `Bearer ${credential.key}` };
  return {
    authorization: `Bearer ${credential.access}`,
    ...(credential.orgId ? { 'x-org-id': credential.orgId } : {}),
  };
}

/** Test and worker headers for one inference call: credentials, OpenCode org, and its session header. */
export function requestHeaders(credential: StoredCredential, session?: string): Record<string, string> {
  return { ...authHeaders(credential), ...(session ? { 'x-opencode-session': session } : {}) };
}

type RequestOptions = {
  method?: string;
  credential?: StoredCredential;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
};

async function request(url: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': userAgent,
    ...(options.credential ? authHeaders(options.credential) : {}),
    ...options.headers,
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await guardedFetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: AbortSignal.timeout(options.timeout ?? 20_000),
    });
  } catch {
    throw new LinkedFailure(0, 'unreachable');
  }
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, ok: response.ok, data, text };
}

export type Identity = {
  label: string;
  externalId: string | null;
  role: string | null;
  credentialKind: string | null;
};

export async function me(credential: StoredCredential): Promise<Identity> {
  const answer = await request(`${origin()}/console/api/v2/me`, { credential });
  if (!answer.ok) throw new LinkedFailure(answer.status, answer.status === 401 ? 'key' : 'unreachable');
  const data = record(answer.data);
  return {
    label: String(data.workspace?.name ?? '').slice(0, 200),
    externalId: data.workspace?.id == null ? null : String(data.workspace.id).slice(0, 200),
    role: data.effective_role == null ? null : String(data.effective_role),
    credentialKind: data.credential?.kind == null ? null : String(data.credential.kind),
  };
}

export function keyCredential(key: string): StoredCredential {
  return { kind: 'api_key', key };
}

export type DeviceStart = {
  deviceCode: string;
  userCode: string;
  url: string;
  interval: number;
  expiresIn: number;
};

export async function startDevice(): Promise<DeviceStart> {
  const base = origin();
  const answer = await request(`${base}/console/auth/device/code`, {
    method: 'POST',
    body: { client_id: clientId, supports_org_scope: true },
  });
  if (!answer.ok) throw new LinkedFailure(answer.status, 'signin');
  const data = record(answer.data);
  const target = data.verification_uri_complete ?? data.verification_uri;
  if (typeof target !== 'string' || !target) throw new LinkedFailure(502, 'signin');
  const url = new URL(target, base);
  // The approval page must be the Console itself, never another site the answer names.
  if (url.origin !== new URL(base).origin) throw new LinkedFailure(502, 'signin');
  return {
    deviceCode: String(data.device_code ?? ''),
    userCode: String(data.user_code ?? ''),
    url: url.href,
    interval: numberOrNull(data.interval) ?? 5,
    expiresIn: numberOrNull(data.expires_in) ?? 600,
  };
}

export type DevicePoll = { pending: 'wait' | 'slow' } | { done: StoredCredential; identity: Identity };

export async function pollDevice(deviceCode: string): Promise<DevicePoll> {
  const answer = await request(`${origin()}/console/auth/device/token`, {
    method: 'POST',
    body: {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: deviceCode,
      client_id: clientId,
    },
  });
  const data = record(answer.data);
  if (answer.status === 200 && data.access_token) {
    const credential: StoredCredential = {
      kind: 'oauth',
      access: String(data.access_token),
      refresh: String(data.refresh_token ?? ''),
      expires: Date.now() + (numberOrNull(data.expires_in) ?? 0) * 1000,
      orgId: data.org_id == null ? null : String(data.org_id),
    };
    return { done: credential, identity: await me(credential) };
  }
  const error = String(data.error ?? '');
  if (error === 'authorization_pending') return { pending: 'wait' };
  if (error === 'slow_down') return { pending: 'slow' };
  throw new LinkedFailure(answer.status, 'signin', error);
}

export async function refresh(credential: Extract<StoredCredential, { kind: 'oauth' }>) {
  const answer = await request(`${origin()}/console/auth/device/token`, {
    method: 'POST',
    body: { grant_type: 'refresh_token', refresh_token: credential.refresh, client_id: clientId },
    // Whoever waits for this is a database statement, and those end after 12 seconds.
    timeout: 8000,
  });
  const data = record(answer.data);
  if (answer.status === 200 && data.access_token) {
    return {
      kind: 'oauth' as const,
      access: String(data.access_token),
      refresh: String(data.refresh_token ?? ''),
      expires: Date.now() + (numberOrNull(data.expires_in) ?? 0) * 1000,
      orgId: data.org_id == null ? credential.orgId : String(data.org_id),
    };
  }
  // Refresh tokens are single use: a refused one ends the sign-in until the owner connects again.
  if (answer.status === 400 || answer.status === 401)
    throw new LinkedFailure(401, 'reconnect', String(data.error ?? ''));
  throw new LinkedFailure(answer.status, 'token');
}

export async function revoke(credential: StoredCredential) {
  if (credential.kind !== 'oauth' || !credential.refresh) return;
  await request(`${origin()}/console/auth/oauth/revoke`, {
    method: 'POST',
    body: { token: credential.refresh, token_type_hint: 'refresh_token', client_id: clientId },
    timeout: 5000,
  }).catch(() => undefined);
}

/** The chat models this credential's workspace can use today, after the free-tier policy above. */
export async function catalogue(credential: StoredCredential): Promise<LinkedModel[]> {
  const answer = await request(`${origin()}/console/api/v1/models`, { credential });
  if (!answer.ok) throw new LinkedFailure(answer.status, answer.status === 401 ? 'key' : 'catalogue');
  return parseCatalogue(answer.data);
}

export function parseCatalogue(data: unknown): LinkedModel[] {
  const models = new Map<string, LinkedModel>();
  for (const [provider, entry] of Object.entries(record(data))) {
    if (provider !== 'opencode' && provider !== 'opencode-go') continue;
    const go = provider === 'opencode-go';
    for (const [id, raw] of Object.entries(record(record(entry).models))) {
      const model = record(raw);
      if ((model.type ?? 'chat') !== 'chat') continue;
      const cost = record(record(model.cost).text);
      const inputPrice = numberOrNull(record(cost.input).price);
      const outputPrice = numberOrNull(record(cost.output).price);
      const free = inputPrice === 0 && outputPrice === 0;
      if (free && !freeModels) continue;
      const tier: Tier = go ? 'go' : free ? 'free' : 'console';
      // The same model in Go and on Console goes through the Go subscription.
      if (models.has(id) && !go) continue;
      const inputs = [
        ...(Array.isArray(model.modalities?.input) ? model.modalities.input : []),
        ...(Array.isArray(model.capabilities?.input) ? model.capabilities.input : []),
      ].map(String);
      const audio = inputs.some((kind) => kind.toLowerCase().startsWith('audio/') || kind === 'audio');
      models.set(id, {
        id,
        tier,
        audio,
        name: String(model.name ?? id).slice(0, 200),
        featured: Boolean(model.go?.featured ?? model.featured ?? false),
        contextLimit: numberOrNull(model.limit?.context),
        inputPrice,
        outputPrice,
        metadata: {
          ...(model.go ? { go: model.go } : {}),
          ...(audio ? { audio: true } : {}),
        },
      });
    }
  }
  return [...models.values()];
}

/** The Go meters, or null when the workspace has no Go subscription or the meter cannot be read. */
export async function usage(credential: StoredCredential): Promise<Meters | null> {
  const answer = await request(`${origin()}/inference/go/v1/usage`, { credential });
  if (answer.status === 401) throw new LinkedFailure(401, 'key');
  if (!answer.ok) return null;
  const source = record(record(answer.data).usage);
  const meter = (value: unknown): Meter | null => {
    const row = record(value);
    if (row.percent == null && row.status == null) return null;
    return {
      status: String(row.status ?? ''),
      percent: Math.max(0, Math.min(100, numberOrNull(row.percent) ?? 0)),
      resetsAt: typeof row.resetsAt === 'string' ? row.resetsAt : null,
    };
  };
  return { rolling: meter(source.rolling), weekly: meter(source.weekly), monthly: meter(source.monthly) };
}

export function billing(raw: unknown): Billing {
  const source = record(raw);
  const opencode = record(source.opencode);
  return {
    input: numberOrNull(source.prompt_tokens) ?? numberOrNull(source.input_tokens) ?? 0,
    output: numberOrNull(source.completion_tokens) ?? numberOrNull(source.output_tokens) ?? 0,
    cost: numberOrNull(source.cost),
    listCost: numberOrNull(opencode.list_cost),
    allowance: numberOrNull(opencode.allowance),
    billingSource: typeof opencode.billing_source === 'string' ? opencode.billing_source : null,
  };
}

/** One session id per conversation or run, so Go can route the prompts together. */
export const sessionFor = (workspace: string, feature: string, subject?: string | null) =>
  'ses_' +
  createHash('sha256')
    .update(`crm:${workspace}:${feature}:${subject ?? crypto.randomUUID()}`)
    .digest('hex')
    .slice(0, 24);

export function openaiBase(tier: Tier) {
  return tier === 'go' ? `${origin()}/inference/go/openai/v1` : `${origin()}/inference/openai/v1`;
}

/** The chat model for one call. Structured answers are asked for and checked here, as for other providers. */
export function textModel(
  credential: StoredCredential,
  model: Pick<LinkedModel, 'id' | 'tier'>,
  session: string,
): LanguageModel {
  return createOpenAICompatible({
    name: `opencode-${model.tier}`,
    apiKey: credential.kind === 'api_key' ? credential.key : credential.access,
    baseURL: openaiBase(model.tier),
    headers: requestHeaders(credential, session),
    fetch: guardedFetch,
  })(model.id);
}

export function audioFormat(bytes: Uint8Array): 'ogg' | 'wav' | 'mp3' {
  const head = Buffer.from(bytes.subarray(0, 12));
  if (head.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WAVE')
    return 'wav';
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return 'mp3';
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'mp3';
  return 'ogg';
}

export function cleanReasoning(value: unknown): string {
  return String(value ?? '')
    .replace(/^\s*[\s\S]*?<\/think>/i, '')
    .replace(/^\s*Thinking[:\s]*/i, '')
    .trim()
    .replace(/^["'«“](.*)["'»”]$/s, '$1')
    .trim();
}

export const voiceInstruction =
  'Write down this voice note exactly as spoken, in its original language. Return only the transcript.';

/** Writes down one voice note with an audio-capable chat model: a raw OpenAI-compatible request with input_audio. */
export async function transcribe(
  credential: StoredCredential,
  model: Pick<LinkedModel, 'id' | 'tier'>,
  session: string,
  audio: Uint8Array,
  timeout = 90_000,
) {
  const url =
    (model.tier === 'go' ? `${origin()}/inference/go` : `${origin()}/inference`) +
    '/openai/v1/chat/completions';
  const answer = await request(url, {
    method: 'POST',
    credential,
    headers: { 'x-opencode-session': session },
    body: {
      model: model.id,
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: voiceInstruction },
            {
              type: 'input_audio',
              input_audio: { data: Buffer.from(audio).toString('base64'), format: audioFormat(audio) },
            },
          ],
        },
      ],
    },
    timeout,
  });
  if (!answer.ok) throw new LinkedFailure(answer.status, 'http', answer.text.slice(0, 500));
  const data = record(answer.data);
  const choice = record(Array.isArray(data.choices) ? data.choices[0] : {});
  const message = record(choice.message);
  const content = typeof message.content === 'string' ? message.content.trim() : '';
  const text = content || cleanReasoning(message.reasoning);
  // Thoughts, or words that were cut off, are a help to staff and nothing to answer a customer on.
  return { text, guessed: !content || choice.finish_reason === 'length', usage: billing(data.usage) };
}
