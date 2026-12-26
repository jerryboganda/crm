import { expect, test } from '@playwright/test';
import { liveAgents } from './agent-shop';
import { turnOf } from './fake-ai';
import { takesTurns } from './people';
import { readContact } from '../src/records';
import { customFieldAction, customFields } from '../src/custom-fields';

takesTurns(test);
const { live, open, product, picture, turn, sent, handovers, idOf, chat } = liveAgents(test);

const questions = (text: string) => text.match(/[?؟]/g)?.length ?? 0;

test('PH-Q2 · a whole sale: one greeting, one question at a time, a picture after a yes, the price with its link, and a person before the payment', async () => {
  const at = await open('Corner bikes');
  await customFields(
    at.owner.id,
    at.workspace,
    customFieldAction.parse({
      ...{ action: 'create', en: 'Riding level', ar: 'مستوى القيادة', type: 'choice', required: false },
      options: [
        { en: 'Beginner', ar: 'مبتدئ' },
        { en: 'Experienced', ar: 'خبير' },
      ],
    }),
  );
  const both = [await product(at, 'Road bike', 40000), await product(at, 'City bike', 30000)];
  await picture(at, 'Road bike and City bike side by side', both);

  // The first answer greets, says who writes and asks one thing.
  at.service.reply = () =>
    turnOf('Happy to help you choose. Have you ridden much before?', { purpose: 'purchase', asks: 'F1' });
  await turn(at, 'Hello, I want to buy a bike');
  expect(sent(at)).toHaveLength(1);
  expect(sent(at)[0]).toContain("I'm Robin, bike advisor at Corner Bikes");
  expect(sent(at)[0]).toMatch(/^Hi \p{L}+,/u);
  const [, name] = sent(at)[0].match(/^Hi (\p{L}+),/u)!;
  expect(questions(sent(at)[0])).toBe(1);

  // What the customer says is kept, and the reply offers the picture as its only question.
  at.service.reply = ({ prompt }) =>
    turnOf(`[[name]], the City bike is calmer and the Road bike is faster.`, {
      ...{ purpose: 'purchase', used: [idOf(prompt, 'Road bike'), idOf(prompt, 'City bike')] },
      facts: [{ field: 'F1', value: 'Beginner', said: 'a beginner' }],
      details: [{ name: 'Rides', said: 'mostly in the city' }],
    });
  await turn(at, 'I am a beginner, mostly in the city');
  expect(sent(at)).toHaveLength(2);
  expect(sent(at)[1]).toMatch(new RegExp(`^${name}, the City bike`));
  expect(sent(at)[1]).toMatch(/Would you like a picture that compares them\?$/);
  expect(questions(sent(at)[1])).toBe(1);
  const [{ contact_id: customer }] = await live.query<{ contact_id: string }>(
    at.workspace,
    'select contact_id from conversations where external_id is not null',
  );
  expect(
    (await readContact(at.owner.id, at.workspace, customer)).contact.fields.find(
      ({ key }: any) => key === 'riding_level',
    )?.value,
  ).toBe('Beginner');

  await turn(at, 'Yes please');
  expect(sent(at).at(-1)).toBe('Road bike and City bike side by side');
  expect(
    live.server.messages.filter(({ account_id }) => account_id === at.account).at(-1)!.attachments,
  ).toHaveLength(1);

  // The price comes from the catalogue and the link from the app.
  at.service.reply = ({ prompt }) =>
    turnOf('Good choice.', {
      ...{ purpose: 'purchase', buy: idOf(prompt, 'City bike'), why: 'It is calm and easy to ride.' },
    });
  await turn(at, 'I will take the City bike');
  const offer = sent(at).at(-1)!;
  expect(offer).toContain('£300');
  expect(offer).toMatch(/https?:\/\/\S+\/pay\/\S+/);
  expect(await handovers(at)).toEqual([]);

  await turn(at, 'Can I speak to someone before I pay?');
  const [{ reason, summary }] = await handovers(at);
  expect(reason).toBe('asked');
  expect(summary).toMatchObject({ links: [{ title: 'City bike' }] });
  expect(summary.asked).toBe('Can I speak to someone before I pay?');
  expect(summary.product.name).toBe('City bike');
  expect(JSON.stringify(summary.details)).toContain('mostly in the city');
  expect(sent(at).at(-1)).toMatch(/passing you to/);

  // A person has it now, so the agent keeps quiet.
  expect(await chat(at)).toMatchObject({ waits: true });
  const before = [sent(at).length, at.service.asked.length];
  await turn(at, 'Is the City bike in stock?');
  expect([sent(at).length, at.service.asked.length]).toEqual(before);
  // Nobody was greeted twice.
  expect(sent(at).filter((text) => text.includes("I'm Robin"))).toHaveLength(1);
});
