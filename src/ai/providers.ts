import { createAnthropic } from '@ai-sdk/anthropic';
import { createAzure } from '@ai-sdk/azure';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createGoogle } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createXai } from '@ai-sdk/xai';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel, TranscriptionModel } from 'ai';
import { z } from 'zod';
import { ClientError } from '../http.ts';
import { guardedFetch, localOrigin } from './fetch.ts';

export type Purpose = 'text' | 'backup' | 'speech';
export type Service = {
  id: string;
  purpose: Purpose;
  provider: ProviderId;
  endpoint: string | null;
  model: string;
  enforces_schema: boolean;
};

/**
 * Whether the provider trains its models on what is sent, as far as its own published terms say. `no`: its terms rule it
 * out unless the account agrees to share. `paid`: they rule it out for paid accounts. `setting`: an account setting
 * decides. `routed`: this app asks for services that do not collect it. `ask`: the terms do not settle it.
 */
export type Training = 'no' | 'paid' | 'setting' | 'routed' | 'ask';

type Provider = {
  name: string;
  speech: boolean;
  training: Training;
  /** Where the provider says so. */
  terms?: string;
  /** The client types the address of their own deployment. */
  address?: true;
  /** Newest first. Offered only when the provider's live list has it, so a retired model never shows. */
  prefer: { text: string[]; speech: string[] };
  /** Where the provider lists the models this key can use. Absent when it has no such list. */
  models?: string;
};

export const providers = {
  openai: {
    name: 'OpenAI',
    speech: true,
    training: 'no',
    terms: 'https://developers.openai.com/api/docs/guides/your-data',
    models: 'https://api.openai.com/v1/models',
    prefer: {
      text: ['gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-luna', 'gpt-5.6-terra', 'gpt-5.6'],
      speech: ['gpt-transcribe'],
    },
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    speech: false,
    training: 'no',
    terms: 'https://www.anthropic.com/legal/commercial-terms',
    models: 'https://api.anthropic.com/v1/models?limit=1000',
    prefer: {
      text: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-haiku-5-5'],
      speech: [],
    },
  },
  google: {
    name: 'Google Gemini',
    speech: true,
    training: 'paid',
    terms: 'https://ai.google.dev/gemini-api/terms',
    models: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    prefer: {
      text: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'],
      speech: ['gemini-3.5-transcribe'],
    },
  },
  openrouter: {
    name: 'OpenRouter',
    speech: false,
    training: 'routed',
    terms: 'https://openrouter.ai/docs/guides/routing/provider-selection',
    models: 'https://openrouter.ai/api/v1/models?supported_parameters=structured_outputs',
    prefer: { text: [], speech: [] },
  },
  groq: {
    name: 'Groq',
    speech: true,
    training: 'no',
    terms: 'https://console.groq.com/docs/legal/services-agreement',
    models: 'https://api.groq.com/openai/v1/models',
    prefer: {
      text: ['openai/gpt-oss-120b', 'qwen/qwen3.6-27b', 'openai/gpt-oss-20b'],
      speech: ['whisper-large-v3', 'whisper-large-v3-turbo'],
    },
  },
  mistral: {
    name: 'Mistral',
    speech: true,
    training: 'setting',
    terms:
      'https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training',
    models: 'https://api.mistral.ai/v1/models',
    prefer: {
      text: ['mistral-large-4', 'mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'],
      speech: ['voxtral-small-transcribe-3-0', 'voxtral-mini-transcribe-3-0', 'voxtral-mini-latest'],
    },
  },
  deepseek: {
    name: 'DeepSeek',
    speech: false,
    training: 'ask',
    terms: 'https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html',
    models: 'https://api.deepseek.com/models',
    prefer: { text: ['deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-flash'], speech: [] },
  },
  xai: {
    name: 'xAI (Grok)',
    speech: true,
    training: 'ask',
    terms: 'https://x.ai/legal/enterprise/faq',
    models: 'https://api.x.ai/v1/models',
    prefer: { text: ['grok-4.7', 'grok-4.6', 'grok-4.5'], speech: ['grok-voice-transcribe-2.0'] },
  },
  azure: {
    name: 'Azure OpenAI',
    speech: true,
    address: true,
    training: 'no',
    terms: 'https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/openai/data-privacy',
    prefer: { text: [], speech: [] },
  },
  nvidia: { name: 'NVIDIA', speech: false, address: true, training: 'ask', prefer: { text: [], speech: [] } },
  compatible: {
    name: 'OpenAI-compatible',
    speech: true,
    address: true,
    training: 'ask',
    prefer: { text: [], speech: [] },
  },
} as const satisfies Record<string, Provider>;
export type ProviderId = keyof typeof providers;
export const providerIds = Object.keys(providers) as ProviderId[];
const about = (id: ProviderId): Provider => providers[id];

/** The free NVIDIA catalogue is for evaluation and its terms bar personal data. */
const trialHosts = ['integrate.api.nvidia.com', 'build.nvidia.com', 'ai.api.nvidia.com'];

export const endpointAddress = z
  .url()
  .max(500)
  .transform((value) => value.replace(/\/+$/, ''))
  .refine((value) => {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' || localOrigin(value))
    );
  });

/** The address a request really goes to, or nothing when the provider has a fixed one. */
export function endpointFor(provider: ProviderId, endpoint: string | null) {
  if (!about(provider).address) return null;
  if (!endpoint) throw new ClientError(400, 'aiAddress');
  if (provider === 'nvidia' && trialHosts.includes(new URL(endpoint).hostname))
    throw new ClientError(400, 'aiTrial');
  return endpoint;
}

type Reach = Pick<Service, 'provider' | 'endpoint' | 'model' | 'enforces_schema'>;

export function textModel(service: Reach, apiKey: string): LanguageModel {
  const { provider, model } = service;
  const baseURL = endpointFor(provider, service.endpoint) ?? undefined;
  const shared = { apiKey, fetch: guardedFetch };
  switch (provider) {
    case 'openai':
      return createOpenAI(shared)(model);
    case 'anthropic':
      return createAnthropic(shared)(model);
    case 'google':
      return createGoogle(shared)(model);
    case 'openrouter':
      return createOpenRouter(shared).chat(model);
    case 'groq':
      return createGroq(shared)(model);
    case 'mistral':
      return createMistral(shared)(model);
    case 'deepseek':
      return createDeepSeek(shared)(model);
    case 'xai':
      return createXai(shared)(model);
    case 'azure':
      return createAzure({ ...shared, baseURL })(model);
    case 'nvidia':
    case 'compatible':
      return createOpenAICompatible({
        ...shared,
        name: provider,
        baseURL: baseURL!,
        supportsStructuredOutputs: service.enforces_schema,
      })(model);
  }
}

export function speechModel(service: Reach, apiKey: string): TranscriptionModel {
  const { provider, model } = service;
  const baseURL = endpointFor(provider, service.endpoint) ?? undefined;
  const shared = { apiKey, fetch: guardedFetch };
  switch (provider) {
    case 'openai':
      return createOpenAI(shared).transcription(model);
    case 'google':
      return createGoogle(shared).transcription(model);
    case 'groq':
      return createGroq(shared).transcription(model);
    case 'mistral':
      return createMistral(shared).transcription(model);
    case 'xai':
      return createXai(shared).transcription(model);
    case 'azure':
      return createAzure({ ...shared, baseURL }).transcription(model);
    case 'compatible':
      return createOpenAI({ ...shared, baseURL }).transcription(model);
    default:
      throw new ClientError(400, 'aiNoSpeech');
  }
}

/**
 * Providers keep requests by default in some cases. None of these conversations should stay with them, and OpenRouter is
 * told to pass them only to services that do not collect them.
 */
export const textOptions = {
  openai: { store: false },
  azure: { store: false },
  openrouter: { provider: { data_collection: 'deny' } },
};

const listed = z.union([
  z.object({ data: z.object({ id: z.string() }).array() }),
  z.object({
    models: z.object({ name: z.string(), supportedGenerationMethods: z.string().array().optional() }).array(),
  }),
]);
const soundly = /transcri|whisper|speech-to-text|stt/i;
const unusable =
  /embed|image|tts|realtime|live|moderation|guard|ocr|rerank|video|audio|robotics|decision|aqa/i;

/**
 * Asks the provider which models this key can use. A wrong key stops here with a plain reason. A provider without
 * a list gives null, and the client types the name of the model.
 */
export async function modelsFor(
  provider: ProviderId,
  endpoint: string | null,
  key: string,
  purpose: Purpose,
): Promise<string[] | null> {
  const address = about(provider).models ?? `${endpointFor(provider, endpoint)}/models`;
  if (purpose === 'speech' && !about(provider).speech) throw new ClientError(400, 'aiNoSpeech');
  if (provider === 'azure') return null;
  const headers: Record<string, string> =
    provider === 'anthropic'
      ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
      : provider === 'google'
        ? { 'x-goog-api-key': key }
        : { authorization: `Bearer ${key}` };
  let answer: Response;
  try {
    answer = await guardedFetch(address, { headers, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ClientError(502, 'aiUnreachable');
  }
  // Google answers a wrong key with 400.
  if ([401, 403].includes(answer.status) || (provider === 'google' && answer.status === 400))
    throw new ClientError(409, 'aiKey');
  if (answer.status === 404 && about(provider).address) return null;
  if (!answer.ok) throw new ClientError(502, 'aiUnreachable');
  const parsed = listed.safeParse(await answer.json().catch(() => null));
  if (!parsed.success) {
    if (about(provider).address) return null;
    throw new ClientError(502, 'aiUnreachable');
  }
  const ids =
    'data' in parsed.data
      ? parsed.data.data.map(({ id }) => id)
      : parsed.data.models
          .filter(
            (model) =>
              purpose === 'speech' || (model.supportedGenerationMethods?.includes('generateContent') ?? true),
          )
          .map(({ name }) => name.replace(/^models\//, ''));
  const speech = purpose === 'speech';
  const prefer = about(provider).prefer[speech ? 'speech' : 'text'];
  const fits = (id: string) =>
    prefer.includes(id) || (speech ? soundly.test(id) : !soundly.test(id) && !unusable.test(id));
  const rank = (id: string) => (prefer.includes(id) ? prefer.indexOf(id) : prefer.length);
  return [...new Set(ids)].filter(fits).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
