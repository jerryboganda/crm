import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Reply = { status: number; body?: unknown } | undefined;

const chatModel = (id: string, input: number, output: number, inputs: string[], extra: object = {}) => ({
  type: 'chat',
  id,
  name: id,
  limit: { context: 128000 },
  cost: { text: { input: { price: input }, output: { price: output } } },
  modalities: { input: inputs, output: ['text'] },
  capabilities: { tools: true, input: inputs.map((kind) => (kind.startsWith('audio/') ? 'audio' : kind)) },
  ...extra,
});

/** The Console catalogue as the models endpoint returns it, with Go and free models that a test can toggle. */
export function openCodeCatalogue(go = true, free = true) {
  return {
    ...(go
      ? {
          'opencode-go': {
            id: 'opencode-go',
            name: 'OpenCode Go',
            models: {
              'glm-5.3-flash': chatModel('glm-5.3-flash', 2, 8, ['text'], { go: { featured: true } }),
              'mimo-v2.6-flash': chatModel('mimo-v2.6-flash', 1, 4, ['text', 'audio/ogg', 'audio/mpeg']),
              'mimo-v2.6-pro': chatModel('mimo-v2.6-pro', 3, 12, ['text', 'audio/ogg']),
            },
          },
        }
      : {}),
    opencode: {
      id: 'opencode',
      name: 'Personal / OpenCode',
      models: {
        ...(free
          ? {
              'big-pickle': chatModel('big-pickle', 0, 0, ['text']),
              'mimo-v2.6-flash-free': chatModel('mimo-v2.6-flash-free', 0, 0, [
                'text',
                'audio/ogg',
                'audio/mpeg',
              ]),
            }
          : {}),
        'paid-chat': chatModel('paid-chat', 1, 2, ['text']),
        'paid-audio': chatModel('paid-audio', 1, 2, ['text', 'audio/ogg']),
        'picture-only': {
          type: 'image',
          id: 'picture-only',
          name: 'Picture only',
          modalities: { input: ['text'], output: ['image/png'] },
        },
        'gpt-transcribe': {
          type: 'transcription',
          id: 'gpt-transcribe',
          name: 'GPT Transcribe',
          modalities: { input: ['text', 'audio/mpeg'], output: ['text'] },
        },
      },
    },
  };
}

export type RecordedCall = {
  path: string;
  tier?: 'go' | 'console';
  model?: string;
  session?: string;
  auth?: 'key' | 'oauth';
  body?: any;
};

/** A stand-in for OpenCode Console and its inference gateway, modelled on the responses captured in the spike. */
export async function fakeOpenCode(port = 0) {
  let serial = 0;
  const state = {
    go: true,
    free: true,
    label: 'Personal',
    orgId: 'org_test_open',
    goodKey: 'oc_sk_good_test_key_0001',
    tokens: new Map<string, { orgId: string }>(),
    refreshTokens: new Set<string>(),
    deviceApproved: false,
    deviceSlow: false,
    deviceCode: '',
    revocations: 0,
    refreshes: 0,
    /** Runs while a refresh is under way, before its answer. */
    whileRefreshing: async () => {},
    keysUsed: 0,
    meStatus: 0,
    modelsStatus: 0,
    usageStatus: 0,
    /** Return this to answer a chat call yourself, or undefined for the default JSON answer. */
    chat: (_body: any, _tier: 'go' | 'console', _headers: any): Reply => undefined,
    /** What the default chat answer says, and where a transcript is placed. */
    answer: { word: 'pong' } as unknown,
    heard: 'hello from the voice note',
    transcriptIn: 'content' as 'content' | 'reasoning' | 'empty',
    billing: null as string | null,
    calls: [] as RecordedCall[],
    catalogue: () => openCodeCatalogue(state.go, state.free),
    stop: async () => {},
  };

  const issue = () => {
    serial++;
    const access = `st_test_${serial}`;
    const refresh = `rt_test_${serial}`;
    state.tokens.set(access, { orgId: state.orgId });
    state.refreshTokens.add(refresh);
    return { access, refresh };
  };

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const raw = Buffer.concat(parts);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const url = (request.url ?? '').split('?')[0];
    const header = (name: string) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const bearer = (header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    let auth: 'key' | 'oauth' | null = null;
    if (bearer === state.goodKey) {
      auth = 'key';
      state.keysUsed++;
    } else if (state.tokens.has(bearer)) {
      const token = state.tokens.get(bearer)!;
      auth = header('x-org-id') === token.orgId ? 'oauth' : null;
    }
    const denied = () =>
      send(401, {
        error:
          auth === 'oauth'
            ? { type: 'authentication_error', message: 'Invalid credential' }
            : { type: 'error', error: { type: 'AuthError', message: 'Unauthorized' } },
      });
    let body: any = {};
    let parsed = false;
    const json = () => {
      if (!parsed) {
        try {
          body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
        } catch {
          body = {};
        }
        parsed = true;
      }
      return body;
    };

    if (url === '/console/auth/device/code' && request.method === 'POST') {
      serial++;
      state.deviceCode = `dev_test_${serial}`;
      state.deviceApproved = false;
      state.deviceSlow = false;
      return send(200, {
        device_code: state.deviceCode,
        user_code: 'TEST-CODE',
        verification_uri: '/console/device',
        verification_uri_complete: `/console/device?user_code=TEST-CODE&client_id=${json().client_id}`,
        expires_in: 600,
        interval: 5,
      });
    }
    if (url === '/console/auth/device/token' && request.method === 'POST') {
      const given = json();
      if (given.grant_type === 'refresh_token') {
        if (!state.refreshTokens.has(given.refresh_token)) return send(400, { error: 'invalid_grant' });
        state.refreshTokens.delete(given.refresh_token);
        state.refreshes++;
        await state.whileRefreshing();
        const pair = issue();
        return send(200, {
          access_token: pair.access,
          refresh_token: pair.refresh,
          expires_in: 3600,
          token_type: 'Bearer',
          org_id: state.orgId,
        });
      }
      if (given.client_id !== 'opencode-console-cli' && given.client_id !== 'opencode-cli')
        return send(400, { error: 'invalid_client' });
      if (state.deviceSlow) return send(400, { error: 'slow_down' });
      if (!state.deviceApproved || given.device_code !== state.deviceCode)
        return send(400, { error: 'authorization_pending' });
      const pair = issue();
      return send(200, {
        access_token: pair.access,
        refresh_token: pair.refresh,
        expires_in: 3600,
        token_type: 'Bearer',
        org_id: state.orgId,
      });
    }
    if (url === '/console/auth/oauth/revoke' && request.method === 'POST') {
      state.revocations++;
      state.refreshTokens.delete(json().token);
      return send(200, {});
    }
    if (url === '/console/api/v2/me') {
      if (!auth) return denied();
      if (state.meStatus)
        return send(state.meStatus, { error: { type: 'error', message: 'service refused' } });
      return send(200, {
        workspace: { id: state.orgId, name: state.label },
        credential: { kind: auth === 'key' ? 'personal_key' : 'session' },
        effective_role: 'owner',
        scopes: [],
      });
    }
    if (url === '/console/api/v1/models') {
      if (!auth) return denied();
      if (state.modelsStatus)
        return send(state.modelsStatus, { error: { type: 'error', message: 'cannot list models' } });
      return send(200, state.catalogue());
    }
    if (url === '/inference/go/v1/usage') {
      if (!auth) return denied();
      if (state.usageStatus)
        return send(state.usageStatus, { error: { type: 'error', message: 'usage refused' } });
      if (!state.go)
        return send(403, {
          type: 'error',
          error: { type: 'EntitlementError', message: 'OpenCode Go subscription required.' },
        });
      return send(200, {
        usage: {
          rolling: { status: 'ok', percent: 12, resetsAt: '2026-12-26T23:00:00.000Z' },
          weekly: { status: 'ok', percent: 40, resetsAt: '2026-12-28T00:00:00.000Z' },
          monthly: { status: 'ok', percent: 20, resetsAt: '2027-01-17T00:00:00.000Z' },
        },
      });
    }
    const chat = url.match(/^\/inference(\/go)?\/openai\/v1\/chat\/completions$/);
    if (chat && request.method === 'POST') {
      if (!auth) return denied();
      const tier = chat[1] ? 'go' : 'console';
      const given = json();
      const session = header('x-opencode-session');
      state.calls.push({ path: url, tier, model: given.model, session, auth, body: given });
      if (tier === 'go' && !state.go)
        return send(403, {
          error: {
            type: 'permission_error',
            message: 'glm-5.3-flash is included in your OpenCode Go subscription. Use opencode-go/… instead',
          },
        });
      const listing = state.catalogue() as Record<string, { models: Record<string, any> }>;
      const provider = tier === 'go' ? listing['opencode-go'] : listing.opencode;
      const model = provider?.models?.[given.model];
      if (!model) {
        if (tier === 'go')
          return send(400, {
            error: {
              type: 'server_error',
              message: `Model ${given.model} isn't included in OpenCode Go. See https://opencode.ai/console/go.`,
            },
          });
        return send(404, { error: { type: 'model_not_found', message: `Model ${given.model} not found` } });
      }
      if (tier === 'go' && !session)
        return send(400, {
          type: 'error',
          error: { type: 'MissingSessionID', message: 'Request is missing x-opencode-session' },
        });
      const custom = state.chat(given, tier, request.headers);
      const parts = Array.isArray(given.messages?.[0]?.content) ? given.messages[0].content : [];
      const audio = parts.find((part: any) => part?.type === 'input_audio');
      const content =
        state.transcriptIn === 'content' ? state.heard : state.transcriptIn === 'reasoning' ? '' : '';
      const answer =
        typeof state.answer === 'string' ? state.answer : JSON.stringify(state.answer ?? { word: 'pong' });
      const reply = custom ?? {
        status: 200,
        body: {
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: 1,
          model: given.model,
          choices: [
            {
              index: 0,
              finish_reason: 'stop',
              message: {
                role: 'assistant',
                content: audio ? content : answer,
                ...(audio && state.transcriptIn === 'reasoning' ? { reasoning: state.heard } : {}),
                ...(audio && state.transcriptIn === 'empty' ? { reasoning: '' } : {}),
              },
            },
          ],
          usage: {
            prompt_tokens: audio ? 55 : 17,
            completion_tokens: audio ? 11 : 3,
            total_tokens: audio ? 66 : 20,
            ...(audio ? { prompt_tokens_details: { audio_tokens: 27 } } : {}),
            cost: 0,
            opencode: {
              billing_source: state.billing ?? (tier === 'go' ? 'go-plus' : 'balance'),
              list_cost: 0.000012,
              allowance: tier === 'go' ? 0.000025 : undefined,
              tokens: { input: 17, output: 3, reasoning: 0 },
            },
          },
        },
      };
      return send(reply.status, reply.body);
    }
    return send(404, { error: { message: 'no such path' } });
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  state.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(() => resolve()));
  };
  return Object.assign(state, {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
}
export type FakeOpenCode = Awaited<ReturnType<typeof fakeOpenCode>>;
