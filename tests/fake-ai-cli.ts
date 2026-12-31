import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type CliCall = {
  provider: string;
  profile: string;
  model: string;
  effort: string | null;
  system: string;
  prompt: string;
  timeoutMs: number;
};

type Session = {
  state: string;
  provider: string;
  profile: string;
  url: string;
  code: string | null;
  input: 'code' | 'none';
  completed: boolean;
  expired: boolean;
};

/**
 * A stand-in for the `ai-cli` helper container: the same HTTP contract as src/ai/cli/helper.ts, with no real CLIs.
 * Tests flip `approved` (as if the person finished signing in at the provider) and read `calls`.
 */
export async function fakeAiCli(token = 'local-ai-cli-token', port = 0) {
  let serial = 0;
  const sessions = new Map<string, Session>();
  const state = {
    token,
    approved: false,
    /** When set, a Claude Code sign-in reports connected only after this code was sent to /login/complete. */
    expectedCode: null as string | null,
    calls: [] as CliCall[],
    logouts: [] as { provider: string; profile: string }[],
    /** Answer text, or an object that is serialised as JSON. */
    answer: { word: 'pong' } as unknown,
    failNext: null as string | null,
    /** While set, every /call answers with this failure code. */
    failAll: null as string | null,
    /** Models per provider, as the helper would list them. */
    models: {
      'claude-code': [
        {
          id: 'opus',
          name: 'Claude Opus 5.6',
          featured: true,
          contextLimit: 1_000_000,
          efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          id: 'sonnet',
          name: 'Claude Sonnet 5.6',
          featured: true,
          contextLimit: 1_000_000,
          efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      codex: [
        {
          id: 'gpt-6.3-astra',
          name: 'GPT-6.3-Astra',
          featured: true,
          contextLimit: null,
          efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          id: 'gpt-6.2-sol',
          name: 'GPT-6.2-Sol',
          featured: false,
          contextLimit: null,
          efforts: ['low', 'medium', 'high'],
        },
      ],
      cline: [
        {
          id: 'anthropic/claude-sonnet-5',
          name: 'anthropic/claude-sonnet-5',
          featured: false,
          contextLimit: null,
        },
      ],
      kilo: [
        {
          id: 'kilo/anthropic/claude-opus-5.6',
          name: 'kilo/anthropic/claude-opus-5.6',
          featured: false,
          contextLimit: null,
        },
      ],
    } as Record<string, unknown[]>,
    profiles: new Set<string>(),
    stop: async () => {},
  };

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Bearer ${state.token}`) return send(401, { failure: 'token' });
    const body = (parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}) as any;
    const provider = String(body.provider ?? '');
    const profile = String(body.profile ?? '');
    switch (request.url) {
      case '/health':
        return send(200, { ok: true });
      case '/login/start': {
        serial++;
        const cliState = crypto.randomUUID();
        const input = provider === 'claude-code' ? 'code' : 'none';
        sessions.set(cliState, {
          state: cliState,
          provider,
          profile,
          url: `https://login.test/${provider}`,
          code: input === 'code' ? null : `CODE-${serial}`,
          input: input as 'code' | 'none',
          completed: false,
          expired: false,
        });
        state.profiles.add(profile);
        return send(200, {
          state: cliState,
          url: `https://login.test/${provider}`,
          code: input === 'code' ? null : `CODE-${serial}`,
          input,
          expiresIn: 600,
        });
      }
      case '/login/complete': {
        const session = sessions.get(String(body.state ?? ''));
        if (!session || session.input !== 'code') return send(400, { failure: 'signin' });
        if (state.expectedCode && body.code !== state.expectedCode) return send(400, { failure: 'signin' });
        session.completed = true;
        return send(200, { ok: true });
      }
      case '/login/poll': {
        const session = sessions.get(String(body.state ?? ''));
        if (!session) return send(200, { status: 'expired' });
        if (session.expired) return send(200, { status: 'expired' });
        const ready =
          state.approved && (session.input !== 'code' || !state.expectedCode || session.completed);
        if (!ready) return send(200, { status: 'pending' });
        return send(200, {
          status: 'connected',
          label: `${session.provider} account ${session.code ?? session.state.slice(0, 4)}`,
          externalId: `ext-${session.profile.slice(-8)}`,
        });
      }
      case '/account/status': {
        const connected = state.profiles.has(profile);
        return send(200, {
          connected,
          label: connected ? `${provider} account` : '',
          externalId: connected ? `ext-${profile.slice(-8)}` : null,
        });
      }
      case '/logout':
        state.logouts.push({ provider, profile });
        state.profiles.delete(profile);
        return send(200, { ok: true });
      case '/models': {
        if (!state.profiles.has(profile)) return send(200, { models: [] });
        return send(200, { models: state.models[provider] ?? [] });
      }
      case '/call': {
        state.calls.push({
          provider,
          profile,
          model: body.model,
          effort: body.effort ?? null,
          system: body.system ?? '',
          prompt: body.prompt ?? '',
          timeoutMs: body.timeoutMs,
        });
        if (state.failAll) return send(200, { ok: false, failure: state.failAll });
        if (state.failNext) {
          const failure = state.failNext;
          state.failNext = null;
          return send(200, { ok: false, failure });
        }
        const text = typeof state.answer === 'string' ? state.answer : JSON.stringify(state.answer);
        return send(200, { ok: true, text, usage: { input: 12, output: 4 }, finishReason: 'stop' });
      }
      default:
        return send(404, { failure: 'path' });
    }
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  state.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(() => resolve()));
  };
  return Object.assign(state, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
}
export type FakeAiCli = Awaited<ReturnType<typeof fakeAiCli>>;
