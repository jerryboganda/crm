import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { answersItself } from './agent-shop';
import { fakeAi } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';
import { agentTakes } from '../src/ai/arrival';
import { scoped } from '../src/db';

takesTurns(test);
// Only an approved topic lets the agent answer, and nothing inside the app approves one yet.
test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs a database that the spec can reach as well');
test.use({ actionTimeout: 20_000 });

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-AI16 · in ${locale} staff read what the agent knows, and only they start it again`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const origin = new URL(info.project.use.baseURL!).origin;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    let workspace = '';
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const { user } = await post('/api/auth/sign-up/email', {
      email: `handover-${crypto.randomUUID()}@example.test`,
      name: 'Lina Owner',
      password: 'handover-screen-only-password',
    });
    const business = { currency: 'GBP', timeZone: 'UTC', template: 'retail' };
    workspace = (
      await post('/api/workspace', { action: 'create', name: 'Corner Bikes', locale, ...business })
    ).id;
    const service = await fakeAi();
    await answersItself({ owner: user, workspace }, service);

    const integration = crypto.randomUUID();
    const channel = crypto.randomUUID();
    await asOwner(
      "insert into integrations (workspace_id,id,kind,external_id,status) values ($1,$2::uuid,'chatwoot',$2::uuid::text,'active')",
      [workspace, integration],
    );
    await asOwner(
      `insert into channels (workspace_id,id,integration_id,external_id,name,kind)
       values ($1,$2::uuid,$3,$2::uuid::text,'Main number','whatsapp')`,
      [workspace, channel, integration],
    );
    const inbox = await page.request.get('/api/inbox?queue=all', { headers: { 'x-workspace': workspace } });
    const [{ conversation }] = (await inbox.json()).rows;
    await asOwner(
      'update conversations set channel_id=$2,external_id=floor(random()*1e9),assignee=null where id=$1',
      [conversation, channel],
    );
    await asOwner('delete from messages where conversation_id=$1', [conversation]);
    const asks =
      locale === 'en' ? 'I want to talk to a person about the Road bike' : 'عايز أكلم موظف عن العجلة';
    const writes = async (text: string) => {
      await asOwner(
        `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming',$3)`,
        [workspace, conversation, text],
      );
      await scoped('', workspace, (tx) => agentTakes(tx, workspace, conversation, text, new Date()));
    };
    await writes(locale === 'en' ? 'Good morning' : 'صباح الخير');
    await page.goto(`/inbox/${conversation}`);
    const thread = page.locator('.thread');
    await expect(thread.getByText(t.agentAnswers, { exact: true })).toBeVisible();
    await asOwner(`update agent_chats set notes=$2::jsonb where conversation_id=$1`, [
      conversation,
      JSON.stringify({
        details: [{ name: locale === 'en' ? 'Rides' : 'الاستخدام', said: 'long rides, 40 km' }],
        product: {
          name: 'Road bike',
          why: locale === 'en' ? 'Made for long rides' : 'مناسبة للمسافات الطويلة',
        },
      }),
    ]);
    await writes(asks);

    const card = thread.locator('.handover');
    await expect(card).toContainText(t.whyAsked);
    await expect(card).toContainText(asks);
    await expect(card).toContainText('long rides, 40 km');
    await expect(card).toContainText('Road bike');
    // What to do comes first, so a small screen shows it without scrolling.
    await expect(card.locator('dt').first()).toHaveText(t.agentNext);
    await expect(card).toContainText(t.nextAnswer);
    await expect(thread.getByText(t.agentAnswers, { exact: true })).toHaveCount(0);
    await expect(thread.getByText(t.agentPaused, { exact: true })).toBeVisible();
    await checkScreen(page, 'handed-over', (file) => info.outputPath(`${file}-${locale}.png`));

    // The summary folds away with the keyboard, for a small screen.
    await card.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(card.getByText(t.whyAsked)).toBeHidden();

    const restart = page.getByRole('button', { name: t.agentRestart, exact: true });
    await restart.focus();
    await page.keyboard.press('Enter');
    await expect(thread.getByText(t.agentAnswers, { exact: true })).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(restart).toHaveCount(0);
    await expect(page.getByText(t.agentAnswersHelp)).toBeVisible();
    await checkScreen(page, 'answers-again', (file) => info.outputPath(`${file}-${locale}.png`));
    expect(problems).toEqual([]);
    await service.stop();
  });
