import type { test as Test } from '@playwright/test';
import { type FakeAi, fakeAi } from './fake-ai';
import { liveShops, type LiveShop } from './live-shop';
import { passTopics } from './agent-pass';
import { asOwner } from './people';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { agentProfile, type AgentProfile, profileAction } from '../src/ai/profile';
import { aiAction, aiSettings } from '../src/ai/settings';
import { agentTopics, topicAction } from '../src/ai/topics';
import { uploadImage } from '../src/library';
import { actWorkspace } from '../src/workspace';

const words = {
  ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'bike advisor', roleAr: 'مستشار الدراجات' },
  ...{ brandEn: 'Corner Bikes', brandAr: 'دراجات الركن', greetingEn: '', greetingAr: '' },
  ...{ identityEn: '', identityAr: '', language: null, dialect: 'standard', tone: '' },
};

type Place = { owner: { id: string }; workspace: string };
async function addTopic(at: Place, fields: object, approved = true) {
  await agentTopics(
    at.owner.id,
    at.workspace,
    topicAction.parse({ action: 'topic', about: 'Anything about bikes', sells: true, ...fields }),
  );
  if (approved) await passTopics(at.workspace, { where: "route<>'team'" });
}
const setMode = (at: Place, automatic: boolean) =>
  asOwner('update ai_settings set automatic=$2,paused_at=null,paused_by=null where workspace_id=$1', [
    at.workspace,
    automatic,
  ]);

/** Connects the model, publishes a profile with one topic, and lets the agent answer by itself. */
export async function answersItself(
  at: Place,
  service: FakeAi,
  { automatic = true, voice = false, dialect = words.dialect } = {},
) {
  const ai = (fields: object) => aiSettings(at.owner.id, at.workspace, aiAction.parse(fields));
  const connection = {
    ...{ action: 'connect', provider: 'compatible', endpoint: service.address },
    ...{ key: service.key, agreed: true },
  };
  await ai({ ...connection, purpose: 'text', model: 'steady-1' });
  if (voice) await ai({ ...connection, purpose: 'speech', model: 'hear-transcribe' });
  await ai({
    ...{ action: 'save', drafts: true, voice, checks: 'off' },
    ...{ textCap: 1_000_000, speechMinutes: 60 },
  });
  const { scopes } = (await agentProfile(at.owner.id, at.workspace, undefined)) as AgentProfile;
  await agentProfile(
    at.owner.id,
    at.workspace,
    profileAction.parse({
      action: 'publish',
      channel: null,
      seen: scopes[0]?.changedAt ?? null,
      words: { ...words, dialect },
    }),
  );
  await addTopic(at, { nameEn: 'Bikes', nameAr: 'الدراجات', route: 'agent' });
  await setMode(at, automatic);
}

/** Businesses whose agent answers customers on WhatsApp, with a message server and a model that a test controls. */
export function liveAgents(test: typeof Test) {
  const live = liveShops(test);
  const services: FakeAi[] = [];
  test.afterAll(() => Promise.all(services.map((service) => service.stop())));

  const product = async (at: LiveShop, name: string, amount = 40000) =>
    (
      (await actWorkspace(at.owner, at.workspace, {
        ...{ action: 'product', name, amount, currency: 'GBP', sku: name.toUpperCase().replaceAll(' ', '-') },
        needsDispatch: false,
      })) as { id: string }
    ).id;
  const answer = (at: LiveShop, title: string, body: string) =>
    approvedAnswers(
      at.owner.id,
      at.workspace,
      answerAction.parse({ action: 'save', kind: 'faq', title, body }),
    );
  const picture = (at: LiveShop, caption: string, products: string[]) =>
    uploadImage(
      new Request('http://ignored.test/', {
        method: 'POST',
        headers: {
          'x-details': encodeURIComponent(JSON.stringify({ caption, products, language: 'both' })),
        },
        body: new Uint8Array([...Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), ...Array(200).fill(1)]),
      }),
      at.owner.id,
      at.workspace,
    );

  async function open(
    name: string,
    { dialect = words.dialect, ...options }: Parameters<typeof answersItself>[2] = {},
  ) {
    const at = await live.shop(name);
    const service = await fakeAi();
    services.push(service);
    await answersItself(at, service, { ...options, dialect });
    return { ...at, service, words: { ...words, dialect } };
  }

  const settle = async (at: LiveShop, rounds = 4) => {
    for (let round = 0; round < rounds; round++) {
      await live.now(at.workspace);
      await live.work(1);
    }
  };
  const hears = async (at: LiveShop, text: string, fields: object = {}) => {
    const { event } = await at.says(text, fields);
    await at.deliver(event);
  };
  /** The customer writes, and everything that follows from it happens. */
  const turn = async (at: LiveShop, text: string, fields: object = {}) => {
    await hears(at, text, fields);
    await settle(at);
  };
  const sent = (at: LiveShop): string[] =>
    live.server.messages
      .filter(({ account_id, message_type }) => account_id === at.account && message_type === 'outgoing')
      .map(({ content }) => content ?? '');
  const handovers = (at: LiveShop) =>
    live.query<{ reason: string; summary: any }>(
      at.workspace,
      'select reason,summary from agent_handovers order by at',
    );
  const chat = async (at: LiveShop) =>
    (
      await live.query<{ id: string; assignee: string | null; waits: boolean; held: boolean }>(
        at.workspace,
        `select id,assignee,waiting_since is not null waits,outreach_held_at is not null held from conversations
         where external_id is not null order by created_at desc limit 1`,
      )
    )[0];
  const sources = (service: FakeAi) => JSON.parse(service.asked.at(-1)!.prompt.split('\n')[1]);
  /** The id that the model was given for one offer. */
  const idOf = (prompt: string, name: string): string =>
    JSON.parse(prompt.split('\n')[1]).offers.find((offer: any) => offer.name === name).id;

  return {
    live,
    open,
    topic: addTopic,
    mode: setMode,
    product,
    answer,
    picture,
    settle,
    hears,
    turn,
    sent,
    handovers,
    chat,
    sources,
    idOf,
  };
}
export type LiveAgent = Awaited<ReturnType<ReturnType<typeof liveAgents>['open']>>;
