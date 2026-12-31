import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { guardedFetch } from '../fetch.ts';
import { type Billing, type Identity, type LinkedModel, LinkedFailure } from './opencode.ts';

/**
 * API-key and gateway adapters for Claude Code (Anthropic API key), ChatGPT Codex (OpenAI API key), Kilo Gateway and
 * Cline's API. Each one is plain HTTPS with an OpenAI-compatible or native SDK client; none needs the CLI helper.
 */

const userAgent = 'SalesWorkspace/0.1 (linked AI account)';

const trim = (value: string | undefined, fallback: string) => (value?.trim() || fallback).replace(/\/+$/, '');
export const anthropicOrigin = () => trim(process.env.CRM_ANTHROPIC_URL, 'https://api.anthropic.com');
export const openaiOrigin = () => trim(process.env.CRM_OPENAI_URL, 'https://api.openai.com');
export const kiloOrigin = () => trim(process.env.CRM_KILO_URL, 'https://ai-gateway.kilo.ai');
export const clineOrigin = () => trim(process.env.CRM_CLINE_URL, 'https://api.cline.bot');

const anthropicVersion = '2023-06-01';

type RequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
};

export async function gatewayRequest(url: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': userAgent,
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

const record = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' ? (value as Record<string, any>) : {};

function model(
  id: string,
  name: string,
  featured: boolean,
  metadata: Record<string, unknown> = {},
): LinkedModel {
  return {
    id,
    tier: 'api',
    audio: false,
    name: name.slice(0, 200) || id,
    featured,
    contextLimit: null,
    inputPrice: null,
    outputPrice: null,
    metadata,
  };
}

const newestByFamily = (rows: { id: string; createdAt: number }[], families: string[]) => {
  const picked = new Set<string>();
  for (const family of families) {
    const found = rows
      .filter((row) => row.id.includes(`-${family}-`) || row.id.endsWith(`-${family}`))
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (found) picked.add(found.id);
  }
  return picked;
};

/* Anthropic API key: Claude Code provider, `api_key` method. */
export async function anthropicCatalogue(key: string): Promise<LinkedModel[]> {
  const rows: { id: string; name: string; createdAt: number }[] = [];
  let after: string | null = null;
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ limit: '1000' });
    if (after) query.set('after_id', after);
    const answer = await gatewayRequest(`${anthropicOrigin()}/v1/models?${query}`, {
      headers: { 'x-api-key': key, 'anthropic-version': anthropicVersion },
    });
    if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
    if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
    const data = record(answer.data);
    const list = Array.isArray(data.data) ? data.data : [];
    for (const raw of list) {
      const item = record(raw);
      if (typeof item.id !== 'string' || !item.id) continue;
      const created = Date.parse(String(item.created_at ?? '')) || 0;
      rows.push({ id: item.id, name: String(item.display_name ?? item.id), createdAt: created });
    }
    if (!data.has_more || typeof data.last_id !== 'string' || !data.last_id) break;
    after = data.last_id;
  }
  const featured = newestByFamily(rows, ['opus', 'sonnet', 'haiku', 'fable']);
  return rows
    .map((row) => model(row.id, row.name, featured.has(row.id), { createdAt: row.createdAt }))
    .sort(
      (a, b) =>
        Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
}

export async function anthropicIdentity(_key: string): Promise<Identity> {
  return { label: 'Anthropic API', externalId: null, role: null, credentialKind: 'api_key' };
}

export function anthropicModel(key: string, modelId: string): LanguageModel {
  return createAnthropic({
    apiKey: key,
    baseURL: `${anthropicOrigin()}/v1`,
    fetch: guardedFetch,
    headers: { 'user-agent': userAgent },
  })(modelId);
}

/* OpenAI API key: ChatGPT Codex provider, `api_key` method. */
const openaiSkip =
  /embedding|tts|whisper|transcribe|audio|realtime|image|dall-e|moderation|sora|search|instruct|deep-research|computer-use|codex-mini-latest/;
const openaiChat = /^(gpt-|chatgpt-|o\d|codex|computer-use)/;

export function parseOpenAiModels(data: unknown): LinkedModel[] {
  const list = Array.isArray(record(data).data) ? record(data).data! : [];
  const rows: { id: string; created: number }[] = [];
  for (const raw of list) {
    const item = record(raw);
    const id = typeof item.id === 'string' ? item.id : '';
    if (!id || openaiSkip.test(id) || !openaiChat.test(id)) continue;
    rows.push({ id, created: Number(item.created) || 0 });
  }
  const featured = newestByFamily(
    rows.map((row) => ({ id: row.id, createdAt: row.created })),
    ['codex', 'astra', 'sol', 'terra'],
  );
  return rows
    .map((row) =>
      model(row.id, row.id, featured.has(row.id) || /^gpt-6\.3|^gpt-5\.\d+-codex/.test(row.id), {
        createdAt: row.created,
      }),
    )
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.id.localeCompare(b.id));
}

export async function openaiCatalogue(key: string): Promise<LinkedModel[]> {
  const answer = await gatewayRequest(`${openaiOrigin()}/v1/models`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
  if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
  return parseOpenAiModels(answer.data);
}

export async function openaiIdentity(_key: string): Promise<Identity> {
  return { label: 'OpenAI API', externalId: null, role: null, credentialKind: 'api_key' };
}

export function openaiModel(key: string, modelId: string): LanguageModel {
  return createOpenAI({
    apiKey: key,
    baseURL: `${openaiOrigin()}/v1`,
    fetch: guardedFetch,
    headers: { 'user-agent': userAgent },
  })(modelId);
}

/* Kilo Gateway: Kilo Code provider, `api_key` method (personal access token or organization bot key). */
export function parseKiloModels(data: unknown): LinkedModel[] {
  const list = Array.isArray(record(data).data) ? record(data).data! : [];
  const models: LinkedModel[] = [];
  for (const raw of list) {
    const item = record(raw);
    const id = typeof item.id === 'string' ? item.id : '';
    if (!id) continue;
    const context = Number(item.context_length ?? item.top_provider?.context_length);
    const chosen = model(id, typeof item.name === 'string' && item.name ? item.name : id, false, {});
    if (Number.isFinite(context) && context > 0) chosen.contextLimit = Math.floor(context);
    models.push(chosen);
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export async function kiloValidate(key: string): Promise<Identity> {
  const answer = await gatewayRequest(`${kiloOrigin()}/api/v1/models`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
  if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
  return { label: 'Kilo Gateway', externalId: null, role: null, credentialKind: 'api_key' };
}

export async function kiloModels(key: string): Promise<LinkedModel[]> {
  const answer = await gatewayRequest(`${kiloOrigin()}/api/v1/models`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
  if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
  return parseKiloModels(answer.data);
}

export function kiloModel(key: string, modelId: string): LanguageModel {
  return createOpenAICompatible({
    name: 'kilo',
    apiKey: key,
    baseURL: `${kiloOrigin()}/api/v1`,
    fetch: guardedFetch,
    headers: { 'user-agent': userAgent },
  })(modelId);
}

/* Cline API: Cline provider, `api_key` method. Existing Cline accounts can create keys at app.cline.bot. */
export async function clineValidate(key: string): Promise<Identity> {
  const answer = await gatewayRequest(`${clineOrigin()}/api/v1/users/me`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
  if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
  const data = record(record(answer.data).data ?? answer.data);
  const label = String(data.name ?? data.email ?? 'Cline account').slice(0, 200);
  return {
    label: label || 'Cline account',
    externalId: data.id == null ? null : String(data.id).slice(0, 200),
    role: null,
    credentialKind: 'api_key',
  };
}

export function parseClineModels(data: unknown): LinkedModel[] {
  const list = Array.isArray(record(data).data) ? record(data).data! : [];
  const ids = new Set<string>();
  for (const raw of list) {
    const item = record(raw);
    const id = typeof item.id === 'string' ? item.id : '';
    if (id) ids.add(id);
  }
  return [...ids].sort().map((id) => model(id, id, /claude|gpt|gemini/.test(id) && !id.includes(':')));
}

export async function clineModels(key: string): Promise<LinkedModel[]> {
  const answer = await gatewayRequest(`${clineOrigin()}/api/v1/models`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (answer.status === 401 || answer.status === 403) throw new LinkedFailure(401, 'key');
  if (!answer.ok) throw new LinkedFailure(answer.status, 'catalogue');
  return parseClineModels(answer.data);
}

export function clineModel(key: string, modelId: string): LanguageModel {
  return createOpenAICompatible({
    name: 'cline',
    apiKey: key,
    baseURL: `${clineOrigin()}/api/v1`,
    fetch: guardedFetch,
    headers: { 'user-agent': userAgent, 'x-response-format': 'openai' },
  })(modelId);
}

/** Token usage in the shape the linked usage table records, from an AI SDK result. */
export function usageOf(usage: {
  inputTokens?: number | null;
  outputTokens?: number | null;
  raw?: unknown;
}): Billing {
  const raw = record(usage.raw);
  const opencode = record(raw.opencode);
  return {
    input: Number(usage.inputTokens ?? raw.prompt_tokens ?? raw.input_tokens ?? 0) || 0,
    output: Number(usage.outputTokens ?? raw.completion_tokens ?? raw.output_tokens ?? 0) || 0,
    cost: typeof raw.cost === 'number' ? raw.cost : null,
    listCost: typeof opencode.list_cost === 'number' ? opencode.list_cost : null,
    allowance: typeof opencode.allowance === 'number' ? opencode.allowance : null,
    billingSource: typeof opencode.billing_source === 'string' ? opencode.billing_source : null,
  };
}

export type GatewayProvider = 'claude-code' | 'codex' | 'kilo' | 'cline';

/** Validates a key for one of the API-key methods and returns what the account is called. */
export async function validateKey(provider: GatewayProvider, key: string): Promise<Identity> {
  switch (provider) {
    case 'claude-code':
      await anthropicCatalogue(key);
      return anthropicIdentity(key);
    case 'codex':
      await openaiCatalogue(key);
      return openaiIdentity(key);
    case 'kilo':
      return kiloValidate(key);
    case 'cline':
      return clineValidate(key);
  }
}

export async function catalogueForKey(provider: GatewayProvider, key: string): Promise<LinkedModel[]> {
  switch (provider) {
    case 'claude-code':
      return anthropicCatalogue(key);
    case 'codex':
      return openaiCatalogue(key);
    case 'kilo':
      return kiloModels(key);
    case 'cline':
      return clineModels(key);
  }
}

export function modelForKey(provider: GatewayProvider, key: string, modelId: string): LanguageModel {
  switch (provider) {
    case 'claude-code':
      return anthropicModel(key, modelId);
    case 'codex':
      return openaiModel(key, modelId);
    case 'kilo':
      return kiloModel(key, modelId);
    case 'cline':
      return clineModel(key, modelId);
  }
}
