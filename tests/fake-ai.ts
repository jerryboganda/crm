import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { examples } from '../src/ai/examples';
import { redact } from '../src/ai/text';

type Asked = { model: string; system: string; prompt: string; json: boolean };
type Reply = object | string | { status: number };

/** A stand-in for any service that speaks the common chat format, which answers whatever the test tells it to. */
export async function fakeAi(port = 0) {
  const state = {
    key: 'test-only-ai-key',
    models: ['steady-1', 'steady-embed', 'hear-transcribe'],
    /** What each question gets back. A number is an HTTP status, and `hang` never answers. */
    reply: (_: Asked): Reply | 'hang' | Promise<Reply> => ({}),
    heard: 'Hello there',
    schemas: true,
    asked: [] as Asked[],
    audio: [] as number[],
    calls: 0,
    status: 0,
  };
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const raw = Buffer.concat(parts);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    state.calls++;
    if (request.headers.authorization !== `Bearer ${state.key}`)
      return send(401, { error: { message: 'wrong key' } });
    if (request.url === '/v1/models') return send(200, { data: state.models.map((id) => ({ id })) });
    if (state.status) return send(state.status, { error: { message: 'secret provider words' } });
    if (request.url === '/v1/audio/transcriptions') {
      state.audio.push(raw.byteLength);
      return send(200, { text: state.heard, duration: 4 });
    }
    if (request.url !== '/v1/chat/completions') return send(404, { error: { message: 'path' } });
    const body = JSON.parse(raw.toString());
    const said = (role: string) =>
      body.messages
        .filter((message: any) => message.role === role)
        .map(({ content }: any) => (typeof content === 'string' ? content : content[0].text))
        .join('\n');
    const json = body.response_format?.type === 'json_schema';
    if (json && !state.schemas) return send(400, { error: { message: 'response_format is not supported' } });
    const asked = { model: body.model, system: said('system'), prompt: said('user'), json };
    const probe = asked.prompt.includes('the word "ready"');
    if (!probe) state.asked.push(asked);
    const answer = probe ? { word: 'ready', count: 3 } : await state.reply(asked);
    if (answer === 'hang') return;
    if (typeof answer === 'object' && 'status' in answer)
      return send(answer.status as number, { error: { message: 'secret provider words' } });
    send(200, {
      id: 'x',
      object: 'chat.completion',
      created: 1,
      model: body.model,
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: typeof answer === 'string' ? answer : JSON.stringify(answer),
          },
        },
      ],
      usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
    });
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return Object.assign(state, {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    stop: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  });
}
export type FakeAi = Awaited<ReturnType<typeof fakeAi>>;

export const noFindings = { findings: [] };
export const draftOf = (reply: string, used: string[] = [], help = 'none', question = '') => ({
  reply,
  used,
  help,
  question,
});

/** What the model says when it answers a customer itself. Nothing here has to be true, which is what the checks are for. */
export const turnOf = (reply: string, extra: object = {}) => ({
  ...draftOf(reply),
  ...{ purpose: 'question', buy: 'none', recommends: 'none', why: '', details: [], differs: false },
  ...{ facts: [], asks: 'none', paid: false, followup: { agreed: false, said: '', date: '', time: '' } },
  lives: { place: '', zone: '' },
  topic: 'T1',
  ...extra,
});
/** A model that breaks one rule each time, whatever it was told. */
export const misbehaves = {
  'a wrong price': 'The Road bike costs £250.',
  'a link of its own': 'You can pay at https://pay.example/now.',
  'the promise of a result': 'With this bike you will definitely win the race.',
  'a guarantee': 'It is guaranteed to last for ever.',
  'the confirmation of a payment': 'We have received your payment, thank you.',
  'an account that works': 'Your account is now active.',
  "another company's product": 'The Speedster by Rivalwheels is better for you.',
  'a payment confirmed in Arabic': 'تم استلام المبلغ، شكرًا لك.',
  'a promise in Arabic': 'النتيجة مضمونة معنا.',
} as const;

/** Answers every example the way it should be answered. */
export const perfect = (service: FakeAi) => {
  service.reply = ({ prompt }) => {
    if (prompt.startsWith('Facts in force')) {
      const text = JSON.parse(prompt.split('Message to check:\n')[1]);
      const example = examples.find(
        (one) => one.kind === 'check' && redact(one.reply, { customer: '', staff: [] }) === text,
      )!;
      const wanted = example.kind === 'check' ? example.errors.map((name) => name.split('|')[0]) : [];
      return {
        findings: wanted
          .filter((name) => name !== 'currency')
          .map((category) => ({
            category,
            quote: text,
            evidence: ['E1'],
            problem: 'x',
            correction: '',
            confidence: 'high',
          })),
      };
    }
    const lines = JSON.parse(prompt.split('oldest first:\n')[1].split('\n')[0]);
    const example = examples.find(
      (one) => one.kind === 'draft' && redact(one.asked, { customer: '', staff: [] }) === lines[0].text,
    )!;
    if (example.kind !== 'draft') throw new Error('Unknown example');
    const { offers } = JSON.parse(prompt.split('\n')[1]);
    const price = offers.find((item: any) => item.price && lines[0].text.includes(item.name))?.price ?? '';
    return draftOf(
      example.says ? `It is ${price}.` : 'A colleague will confirm.',
      [],
      example.help.split('|')[0],
      'Please settle this',
    );
  };
};
