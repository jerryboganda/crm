import { type LinkedModel, LinkedFailure } from './opencode.ts';
import type { Effort, LinkedProviderId } from './providers.ts';

/**
 * Client of the `ai-cli` helper container, which owns the official Claude Code, Codex, Cline and Kilo CLIs and one
 * isolated home folder per account. The app never runs a CLI itself; it asks the helper to sign in, list models or
 * answer one question in the right profile.
 */
export const cliConfigured = () =>
  Boolean(process.env.CRM_AI_CLI_URL?.trim() && process.env.CRM_AI_CLI_TOKEN?.trim());

const helperUrl = (path: string) => `${process.env.CRM_AI_CLI_URL!.trim().replace(/\/+$/, '')}${path}`;

export async function cliRequest<T>(path: string, body: unknown, timeout = 30_000): Promise<T> {
  if (!cliConfigured()) throw new LinkedFailure(503, 'unavailable');
  let response: Response;
  try {
    response = await fetch(helperUrl(path), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.CRM_AI_CLI_TOKEN!.trim()}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))
      throw new LinkedFailure(504, 'timeout');
    throw new LinkedFailure(0, 'unreachable');
  }
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const code = typeof data?.failure === 'string' ? data.failure : 'unavailable';
    throw new LinkedFailure(response.status, code);
  }
  return data as T;
}

export type CliProvider = Exclude<LinkedProviderId, 'opencode'>;
export type CliLoginStart = {
  state: string;
  url: string;
  code: string | null;
  /** `code`: the person pastes a code from the provider's page back here (Claude Code). `none`: wait for the browser. */
  input: 'code' | 'none';
  expiresIn: number;
};
export type CliPoll =
  | { status: 'pending'; slow?: boolean }
  | { status: 'connected'; label: string; externalId: string | null }
  | { status: 'expired' }
  | { status: 'failed'; reason: string };

const providerNames: Record<CliProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'ChatGPT Codex',
  cline: 'Cline',
  kilo: 'Kilo Code',
};

export const cliLoginStart = (provider: CliProvider, profile: string) =>
  cliRequest<CliLoginStart>('/login/start', { provider, profile });

export const cliLoginComplete = (state: string, code: string) =>
  cliRequest<{ ok: boolean }>('/login/complete', { state, code });

export const cliLoginPoll = (state: string) => cliRequest<CliPoll>('/login/poll', { state });

export const cliLoginCancel = (state: string) =>
  cliRequest<{ ok: boolean }>('/login/cancel', { state }).catch(() => ({ ok: false }));

export const cliStatus = (provider: CliProvider, profile: string) =>
  cliRequest<{ connected: boolean; label: string; externalId: string | null }>('/account/status', {
    provider,
    profile,
  });

export const cliLogout = (provider: CliProvider, profile: string) =>
  cliRequest<{ ok: boolean }>('/logout', { provider, profile }).catch(() => ({ ok: false }));

export type CliModel = {
  id: string;
  name: string;
  featured: boolean;
  contextLimit: number | null;
  efforts?: string[];
  defaultEffort?: string;
};

export async function cliCatalogue(provider: CliProvider, profile: string): Promise<LinkedModel[]> {
  const answer = await cliRequest<{ models: CliModel[] }>('/models', { provider, profile }, 45_000);
  return (answer.models ?? [])
    .filter((item) => item && typeof item.id === 'string' && item.id)
    .map((item) => ({
      id: item.id,
      tier: 'cli' as const,
      audio: false,
      name: (item.name || item.id).slice(0, 200),
      featured: Boolean(item.featured),
      contextLimit: item.contextLimit ?? null,
      inputPrice: null,
      outputPrice: null,
      metadata: {
        ...(item.efforts?.length ? { efforts: item.efforts } : {}),
        ...(item.defaultEffort ? { defaultEffort: item.defaultEffort } : {}),
      },
    }));
}

export type CliCallInput = {
  provider: CliProvider;
  profile: string;
  model: string;
  effort: Effort | null;
  system: string;
  prompt: string;
  timeoutMs: number;
};

export type CliCallOutput = {
  text: string;
  input: number;
  output: number;
  finishReason: string | null;
};

/**
 * One question to a CLI in its own profile. The helper answers `{ ok: false, failure }` for a refusal of the
 * provider, the account or the service, with a code the gateway already knows how to map and fall back on.
 */
export async function cliCall(input: CliCallInput): Promise<CliCallOutput> {
  const answer = await cliRequest<{
    ok: boolean;
    failure?: string;
    text?: string;
    usage?: { input?: number; output?: number };
    finishReason?: string | null;
  }>('/call', input, input.timeoutMs + 15_000);
  if (!answer.ok) {
    const failure = answer.failure ?? 'unavailable';
    const status =
      failure === 'key'
        ? 401
        : failure === 'busy'
          ? 429
          : failure === 'model'
            ? 404
            : failure === 'refused'
              ? 400
              : 502;
    throw new LinkedFailure(status, failure);
  }
  return {
    text: String(answer.text ?? ''),
    input: Number(answer.usage?.input ?? 0) || 0,
    output: Number(answer.usage?.output ?? 0) || 0,
    finishReason: answer.finishReason ?? null,
  };
}

export const cliDisplayName = (provider: CliProvider) => providerNames[provider];

/** A profile name the helper accepts: lowercase letters, digits and dashes, tied to the workspace or platform account. */
export const workspaceCliProfile = (workspace: string, account: string) =>
  `w-${workspace.replace(/-/g, '').slice(0, 16)}-${account.replace(/-/g, '')}`.slice(0, 64);
export const platformCliProfile = (account: string) => `p-${account.replace(/-/g, '')}`.slice(0, 64);
