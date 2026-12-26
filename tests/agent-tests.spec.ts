import { expect, test } from '@playwright/test';
import { turnOf } from './fake-ai';
import { liveAgents } from './agent-shop';
import { asOwner, takesTurns } from './people';

takesTurns(test);
const { open, topic, product, answer, picture, turn, sent, handovers, idOf } = liveAgents(test);
const hours = 'We are open from nine to five on weekdays.';

test('PH-Q3 · a question back is an answer too, so an unapproved topic goes to a person', async () => {
  const at = await open('Unsure bikes');
  await answer(at, 'Opening hours', hours);
  await topic(at, { nameEn: 'Jobs', nameAr: 'الوظائف', about: 'Working here', route: 'agent' }, false);
  at.service.reply = () =>
    turnOf(`${hours} Do you mean a job?`, { purpose: 'unclear', topic: 'T2', used: ['A1'] });
  await turn(at, 'It is about the work');
  expect(await handovers(at)).toMatchObject([{ reason: 'notApproved' }]);
  expect(sent(at).join('\n')).not.toContain(hours);
});

test('PH-Q3 · words without a source do not travel along with a question back', async () => {
  const at = await open('Chatty bikes');
  at.service.reply = () =>
    turnOf('We repair every bike within a day. Is it about a repair?', { purpose: 'unclear', topic: 'none' });
  await turn(at, 'It is about the thing');
  expect(sent(at).at(-1)).toContain('Is it about a repair?');
  expect(sent(at).at(-1)).not.toContain('within a day');
});

test('PH-Q3 · a picture that was offered stays here once its topic lost the approval', async () => {
  const at = await open('Withdrawn bikes');
  const both = [await product(at, 'Road bike'), await product(at, 'City bike', 30000)];
  await picture(at, 'Road bike and City bike side by side', both);
  await topic(at, { nameEn: 'Hours', nameAr: 'المواعيد', about: 'When we open', route: 'agent' });
  at.service.reply = ({ prompt }) =>
    turnOf('The Road bike is faster and the City bike is calmer.', {
      ...{ purpose: 'purchase', used: ['Road bike', 'City bike'].map((name) => idOf(prompt, name)) },
    });
  await turn(at, 'Which of your bikes suits me?');
  expect(sent(at)[0]).toMatch(/Would you like a picture that compares them\?$/);
  await asOwner(
    "update agent_topics set approved_at=null,approved_by=null where workspace_id=$1 and name_en='Bikes'",
    [at.workspace],
  );
  await turn(at, 'Yes please');
  expect(await handovers(at)).toMatchObject([{ reason: 'notApproved' }]);
  expect(sent(at)).not.toContain('Road bike and City bike side by side');
});
