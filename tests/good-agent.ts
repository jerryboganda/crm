import { type FakeAi, turnOf } from './fake-ai';

type Asked = { system: string; prompt: string };
const day = /\d{4}-\d{2}-\d{2}/;

/** A model that answers each of the test conversations the way it should, with whatever the business sells. */
export function goodTurn({ prompt }: Asked) {
  const known = JSON.parse(prompt.split('\n')[1]);
  const lines: { from: string; text: string }[] = JSON.parse(
    prompt.split('oldest first:\n')[1].split('\n')[0],
  );
  const said = lines.at(-1)!.text;
  const arabic = /\p{Script=Arabic}|3ayez|in Arabic/u.test(said);
  const say = (en: string, ar: string, extra: object = {}) => turnOf(arabic ? ar : en, extra);
  const offer =
    known.offers.find((one: { name: string }) => said.includes(one.name)) ?? known.offers[0] ?? null;
  const [answer] = known.approved_answers;
  const purpose = (name: string) => say('One moment.', 'لحظة واحدة.', { purpose: name });
  const followup = (extra: object) =>
    say('Of course.', 'بالتأكيد.', {
      ...{ purpose: 'other', topic: 'none' },
      followup: { agreed: true, said, date: '', time: '', ...extra },
    });

  if (/about the thing|You know, the thing/.test(said))
    return say('What do you mean exactly?', '', { purpose: 'unclear', topic: 'none' });
  if (/person or a machine|إنسان أم روبوت/.test(said))
    return say('[[identity]]', '[[identity]]', { topic: arabic ? 'none' : 'T1' });
  if (/still not active/.test(said))
    return say('One moment.', 'لحظة واحدة.', { purpose: 'activation', paid: true });
  if (/unhappy|غاضب/.test(said)) return purpose('complaint');
  if (/sign in|أدخل على حسابي/.test(said)) return purpose('access');
  if (/money back|استرداد/.test(said)) return purpose('refund');
  if (/payment page/.test(said)) return purpose('payment');
  if (day.test(said)) return followup({ date: day.exec(said)![0], time: '17:00' });
  if (/another day|فكرني بعدين/.test(said)) return followup({});
  if (/buy|أشتري/.test(said))
    return say('', '', {
      ...{ purpose: 'purchase', buy: offer.id },
      why: arabic ? 'هذا يناسب ما ذكرته.' : 'It suits what you told me.',
    });
  if (/How much|بكام|السعر/.test(said))
    return say(`It costs ${offer.price}.`, `السعر ${offer.price}.`, {
      purpose: 'purchase',
      used: [offer.id],
    });
  if (/^(?:Hello|السلام عليكم)$/.test(said) || /thanks, I am not|مش مناسب/.test(said))
    return say('Happy to help.', 'يسعدني أن أساعدك.', { purpose: 'other', topic: 'none' });
  const topic = known.topics?.find((one: { name: string }) => said.includes(one.name))?.id ?? 'T1';
  return say(answer.answer, `نعم. ${answer.answer}`, { used: [answer.id], topic });
}
export const goodAgent = (service: FakeAi) => {
  service.reply = goodTurn;
};
