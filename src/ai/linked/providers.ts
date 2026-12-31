import { z } from 'zod';

/** The AI providers a workspace or the platform can link. Every one offers its official CLI login and an API key or gateway token. */
export const linkedProviderIds = ['opencode', 'claude-code', 'codex', 'cline', 'kilo'] as const;
export type LinkedProviderId = (typeof linkedProviderIds)[number];

/** How an account proves who it is: a key or gateway token, a browser/device sign-in, or an official CLI login. */
export type LinkedMethod = 'api_key' | 'oauth' | 'cli';

export const effortValues = ['off', 'low', 'medium', 'high', 'max'] as const;
export type Effort = (typeof effortValues)[number];
export const effortSchema = z.enum(effortValues);

export type ProviderInfo = {
  id: LinkedProviderId;
  name: string;
  /** Methods this provider can be linked with, in the order the screens offer them. */
  methods: LinkedMethod[];
  /** Label of the official CLI login button, where the provider has one. */
  cliName: string | null;
  /** What the API-key field is called. */
  keyName: string;
};

export const providerInfo: Record<LinkedProviderId, ProviderInfo> = {
  opencode: {
    id: 'opencode',
    name: 'OpenCode',
    methods: ['oauth', 'api_key'],
    cliName: null,
    keyName: 'OpenCode Console API key',
  },
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code',
    methods: ['cli', 'api_key'],
    cliName: 'Claude Code',
    keyName: 'Anthropic API key',
  },
  codex: {
    id: 'codex',
    name: 'ChatGPT Codex',
    methods: ['cli', 'api_key'],
    cliName: 'ChatGPT Codex',
    keyName: 'OpenAI API key',
  },
  cline: {
    id: 'cline',
    name: 'Cline',
    methods: ['cli', 'api_key'],
    cliName: 'Cline',
    keyName: 'Cline API key',
  },
  kilo: {
    id: 'kilo',
    name: 'Kilo Code',
    methods: ['cli', 'api_key'],
    cliName: 'Kilo Code',
    keyName: 'Kilo Gateway personal access token',
  },
};

export const isProvider = (value: string): value is LinkedProviderId =>
  (linkedProviderIds as readonly string[]).includes(value);

/** The providers after the one chosen, in the fixed order the fallback chain walks. */
export function providersAfter(provider: string): LinkedProviderId[] {
  const at = linkedProviderIds.indexOf(provider as LinkedProviderId);
  return linkedProviderIds.slice(at < 0 ? 0 : at + 1);
}

/** The top-level reasoning level the AI SDK and the OpenAI-compatible gateways expect. `null` leaves it to the provider. */
export function sdkReasoning(effort: Effort | null | undefined) {
  if (!effort) return undefined;
  return effort === 'off' ? ('none' as const) : effort;
}

/** The four CLI providers work on the helper service; OpenCode talks to its own Console and inference bases. */
export function isCliProvider(provider: string): provider is Exclude<LinkedProviderId, 'opencode'> {
  return provider === 'claude-code' || provider === 'codex' || provider === 'cline' || provider === 'kilo';
}

/** Display order for models: featured first, then by name. Matches the existing OpenCode ordering for its tiers. */
export function rankTier(tier: string): number {
  return tier === 'go' ? 0 : tier === 'console' ? 1 : tier === 'free' ? 2 : 3;
}

export const effortWord: Record<Effort, string> = {
  off: 'aiEffortOff',
  low: 'aiEffortLow',
  medium: 'aiEffortMedium',
  high: 'aiEffortHigh',
  max: 'aiEffortMax',
};
