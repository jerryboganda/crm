import { expect, test } from '@playwright/test';
import { type LiveAgent, liveAgents } from './agent-shop';
import { turnOf } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { wordsFor } from '../src/ai/agent-words';
import { type AgentWords, dialects, faultIn, identify, voiceIn } from '../src/ai/greeting';
import { faultsIn, type Known } from '../src/ai/test-judge';
import { sendOutreach } from '../src/outreach';

takesTurns(test);
const agents = liveAgents(test);
const { live, product, picture, turn, sent, settle, idOf } = agents;
const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
/** What people write in Egypt and nobody writes in standard Arabic, and the other way round. */
const egyptian = /هحوّلك|هيرد|هيردوا|تحب أبعتلك|ما تدفعش|قوللي|هنكتبلك|بنكتبلك|زمايلي/;
const standard = /سأحوّلك|سيرد|سيردون|هل تحب|لا تدفع|سنكتب|نكتب إليك/;

async function open(name: string, dialect: string) {
  const at = await agents.open(name, { dialect });
  await asOwner(
    `update workspaces set outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00"}' where id=$1`,
    [at.workspace],
  );
  return at;
}
const last = (at: LiveAgent) => sent(at).at(-1)!;

test('PH-AI2 · an agent that speaks Egyptian does so in every sentence that the app writes', async () => {
  const at = await open('Cairo bikes', 'egyptian');
  const both = [await product(at, 'Road bike'), await product(at, 'City bike', 30000)];
  await picture(at, 'Road bike and City bike', both);

  // The comparison.
  at.service.reply = ({ prompt }) =>
    turnOf('الـ Road bike أسرع والـ City bike أهدى.', {
      ...{ purpose: 'purchase', used: ['Road bike', 'City bike'].map((name) => idOf(prompt, name)) },
    });
  await turn(at, 'إيه الفرق بينهم؟');
  expect(last(at)).toMatch(/تحب أبعتلك صورة تقارن بينهم؟$/);
  expect(last(at)).not.toMatch(standard);

  // The total on the payment page.
  at.service.reply = ({ prompt }) =>
    turnOf('', { purpose: 'purchase', buy: idOf(prompt, 'Road bike'), why: 'دي أنسب ليك.' });
  await turn(at, 'عايز أشتري Road bike');
  expect(last(at)).toMatch(/راجع الإجمالي.*ما تدفعش دلوقتي/);
  expect(last(at)).not.toMatch(standard);

  // The time to write again, and the message that goes then.
  const said = `اكتب لي يوم ${day} الساعة 17:00`;
  at.service.reply = () =>
    turnOf('أكيد.', {
      ...{ purpose: 'other', topic: 'none', followup: { agreed: true, said, date: day, time: '17:00' } },
    });
  await turn(at, said);
  expect(last(at)).toMatch(/هنكتبلك هنا .*17:00|هنكتبلك هنا .*05:00/);
  expect(last(at)).not.toMatch(standard);
  await turn(at, 'أيوه');
  expect(last(at)).toMatch(/^اتفقنا\. هنكتبلك هنا/);
  const [{ id }] = await live.query<{ id: string }>(
    at.workspace,
    "select id from outreach where workflow='agreed'",
  );
  await asOwner('update outreach set due_at=now() where id=$1', [id]);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never);
  await settle(at);
  expect(last(at)).toMatch(/بنكتبلك.*اللي اتفقنا عليه/);

  // A person, open or closed.
  await turn(at, 'عايز أكلم موظف');
  expect(last(at)).toMatch(/هحوّلك/);
  expect(last(at)).not.toMatch(standard);
});

test('PH-AI2 · standard Arabic stays as it was, and a payment in Egyptian confirms nothing', async () => {
  const formal = await open('Formal bikes', 'standard');
  await turn(formal, 'عايز أكلم موظف');
  expect(last(formal)).toMatch(/^سأحوّلك/);
  expect(last(formal)).not.toMatch(egyptian);

  const at = await open('Paying bikes', 'egyptian');
  at.service.reply = () => turnOf('', { purpose: 'payment', topic: 'none', paid: true });
  await turn(at, 'دفعت خلاص');
  expect(last(at)).toMatch(/ما أقدرش أشوف المدفوعات بنفسي.*هحوّلك/s);
  expect(last(at)).not.toMatch(standard);
});

test('PH-AI2 · every dialect has all the words with the same blanks, and says honestly who writes', () => {
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  const formal = wordsFor('ar', 'standard');
  for (const dialect of dialects) {
    const words = wordsFor('ar', dialect);
    for (const key of Object.keys(formal) as (keyof typeof formal)[]) {
      expect([dialect, key, blanks(words[key])]).toEqual([dialect, key, blanks(formal[key])]);
      // One question at a time counts here too.
      expect([dialect, key, words[key].match(/؟/g)?.length ?? 0]).toEqual([
        ...[dialect, key, formal[key].match(/؟/g)?.length ?? 0],
      ]);
    }
    expect(wordsFor('en', dialect)).toBe(wordsFor('en', 'standard'));
    // The test conversations would hold these sentences against the agent.
    const known: Known = {
      ...{ language: 'ar', offers: [], answers: [], links: [], own: [], staff: [], over: false },
      ...{ identity: null, said: '', pictured: [], shared: [] },
    };
    for (const [key, text] of Object.entries(words))
      expect([dialect, key, faultsIn(text, known)]).toEqual([dialect, key, []]);

    const profile = {
      ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'bike advisor', roleAr: 'مستشار الدراجات' },
      ...{ brandEn: 'Corner Bikes', brandAr: 'دراجات الركن', greetingEn: '', greetingAr: '' },
      ...{ identityEn: '', identityAr: '', language: null, dialect, tone: '' },
    } satisfies AgentWords;
    const voice = voiceIn(profile, 'ar');
    // Nothing has to be added to what stands in for an empty answer.
    expect(identify(voice)).toBe(voice.identity.replace('{brand}', 'دراجات الركن'));
    expect(faultIn({ ...profile, identityAr: voice.identity })).toBeNull();
    // Whatever the business left out is added in the same dialect.
    const short = identify({ ...voice, identity: 'أنا {name}.' });
    expect(short).toMatch(/مساعد آلي/);
    expect(identify({ ...voice, identity: short })).toBe(short);
  }
  expect(wordsFor('ar', 'egyptian').person).toMatch(egyptian);
  expect(wordsFor('ar', 'gulf').person).not.toBe(formal.person);
  expect(wordsFor('ar', 'levantine').person).not.toBe(formal.person);
  // The wording differs from country to country there, so the agent stays formal.
  expect(wordsFor('ar', 'maghrebi')).toBe(formal);
});
