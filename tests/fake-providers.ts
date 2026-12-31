import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * One stand-in address for Anthropic, OpenAI, Kilo Gateway and Cline API. The four origins are told apart by their
 * keys and headers, the same way the real services are. Records every call for assertions.
 */
export async function fakeProviders() {
  const good = {
    anthropic: 'sk-ant-good-key-0001',
    openai: 'sk-openai-good-key-0002',
    kilo: 'kilo_pat_good_token_0003',
    cline: 'cline_good_key_0004',
  };
  const state = {
    good,
    calls: [] as { path: string; body: any; headers: Record<string, string | string[] | undefined> }[],
    answer: { word: 'pong' } as unknown,
    /** Overrides the JSON answer of the Anthropic messages route. */
    anthropicStatus: 0,
    stop: async () => {},
  };

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const raw = Buffer.concat(parts).toString('utf8');
    let body: any = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
    const url = (request.url ?? '').split('?')[0];
    const header = (name: string) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const bearer = (header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const send = (status: number, data: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    state.calls.push({ path: url, body, headers: request.headers });
    const answer = JSON.stringify(state.answer);

    if (url === '/v1/models' && header('x-api-key') !== undefined) {
      // Anthropic.
      if (header('x-api-key') !== good.anthropic || !header('anthropic-version'))
        return send(401, { error: { type: 'authentication_error' } });
      return send(200, {
        data: [
          {
            type: 'model',
            id: 'claude-opus-5-6',
            display_name: 'Claude Opus 5.6',
            created_at: '2026-12-21T00:00:00Z',
          },
          {
            type: 'model',
            id: 'claude-sonnet-5-6',
            display_name: 'Claude Sonnet 5.6',
            created_at: '2026-12-21T00:00:00Z',
          },
          {
            type: 'model',
            id: 'claude-haiku-5-5',
            display_name: 'Claude Haiku 5.5',
            created_at: '2026-10-07T00:00:00Z',
          },
        ],
        has_more: false,
        first_id: 'claude-opus-5-6',
        last_id: 'claude-haiku-5-5',
      });
    }
    if (url === '/v1/models') {
      // OpenAI.
      if (bearer !== good.openai) return send(401, { error: { message: 'Incorrect API key provided' } });
      return send(200, {
        object: 'list',
        data: [
          { id: 'gpt-6.3-astra', object: 'model', created: 1796996550, owned_by: 'openai' },
          { id: 'gpt-6.2-sol', object: 'model', created: 1796000000, owned_by: 'openai' },
          { id: 'text-embedding-3-large', object: 'model', created: 1700000000, owned_by: 'openai' },
          { id: 'gpt-image-1', object: 'model', created: 1700000000, owned_by: 'openai' },
          { id: 'gpt-4o-audio-preview', object: 'model', created: 1700000000, owned_by: 'openai' },
        ],
      });
    }
    if (url === '/api/v1/models') {
      // Kilo answers 401 for a bad token and scopes the list to a good one; Cline's list is public.
      if (bearer.startsWith('kilo_') && bearer !== good.kilo) return send(401, { error: 'invalid_token' });
      if (bearer.startsWith('cline_')) {
        return send(200, {
          object: 'list',
          data: [
            { id: 'anthropic/claude-sonnet-4-6', object: 'model', owned_by: 'anthropic' },
            { id: 'openai/gpt-6.3-astra', object: 'model', owned_by: 'openai' },
          ],
        });
      }
      return send(200, {
        data: [
          { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', context_length: 200000 },
          { id: 'openai/gpt-6.3-astra', name: 'GPT-6.3 Astra', context_length: 400000 },
          { id: 'kilo-auto/efficient', name: 'Kilo Auto', context_length: 128000 },
        ],
      });
    }
    if (url === '/api/v1/users/me') {
      if (bearer !== good.cline) return send(401, { error: 'Unauthorized' });
      return send(200, { data: { id: 'user_cline_1', name: 'Cline Person', email: 'cline@example.test' } });
    }
    if (url === '/api/v1/chat/completions' && request.method === 'POST') {
      const kilo = bearer === good.kilo;
      const cline = bearer === good.cline;
      if (!kilo && !cline) return send(401, { error: 'Unauthorized' });
      return send(200, {
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: 1,
        model: body.model,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: answer } }],
        usage: { prompt_tokens: 30, completion_tokens: 6, total_tokens: 36 },
      });
    }
    if (url === '/v1/messages' && request.method === 'POST') {
      if (header('x-api-key') !== good.anthropic)
        return send(401, { error: { type: 'authentication_error' } });
      if (state.anthropicStatus)
        return send(state.anthropicStatus, { error: { type: 'overloaded_error', message: 'Overloaded' } });
      return send(200, {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [{ type: 'text', text: answer }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 25, output_tokens: 7 },
      });
    }
    return send(404, { error: { message: 'no such path' } });
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(() => resolve()));
  };
  return Object.assign(state, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
}
export type FakeProviders = Awaited<ReturnType<typeof fakeProviders>>;
