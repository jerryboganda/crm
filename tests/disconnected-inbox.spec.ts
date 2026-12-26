import { expect, test } from '@playwright/test';
import { liveShops } from './live-shop';
import { mailFolder } from './mail-folder';
import { takesTurns } from './people';
import { watchHealth } from '../src/care';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings } from '../src/channel-settings';
import { runJobs } from '../src/jobs';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

// The steps are those of docs/RUNBOOK_DISCONNECTED_INBOX.md, in the same order.
takesTurns(test);
const live = liveShops(test);
const { shop, query, colleague } = live;
const second = { id: 77_001, name: 'Second Customer', phone_number: '+201000000077' };

test('PH-B07 · an inbox is cut off, the named person hears, and after it is back nothing is lost or doubled', async () => {
  const letters = await mailFolder();
  const at = await shop('Cut bicycles');
  const lead = await colleague(at, 'Inbox lead', 'manager');
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await actWorkspace(at.owner, at.workspace, { action: 'alerts', contact: lead.id, lateFollowups: 20 });
  let clock = Date.now() + 300 * 86_400_000;
  const round = async () => {
    await catchUp({ workspace_id: at.workspace } as never);
    await watchHealth((clock += 600_000));
    for (let turn = 0; turn < 4; turn++) {
      await query(
        at.workspace,
        "update jobs set run_at=now() where failed_at is null and kind='health.tell'",
      );
      await runJobs(handlers, 64);
    }
  };
  const told = async () => (await letters(lead.email)).map(({ purpose }) => purpose).sort();
  const troubles = async () => (await readWorkspace(lead.id, at.workspace)).care!.troubles;
  const kept = async () =>
    (
      await query<{ body: string }>(
        at.workspace,
        `select m.text body from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         where c.channel_id is not null and m.direction='incoming' order by m.external_id::bigint`,
      )
    ).map(({ body }) => body);

  // 1. Before: a message arrives as usual, and nothing is wrong.
  const before = await at.says('Before the cut');
  await at.deliver(before.event);
  await round();
  expect(await troubles()).toEqual([]);
  const [{ id: channel }] = await query<{ id: string }>(
    at.workspace,
    "select id from channels where kind='whatsapp'",
  );

  // 2. The provider ends the connection. Customers go on writing, and no notice of it reaches the app.
  at.inbox.reauthorization_required = true;
  live.server.stopListing(true);
  await catchUp({ workspace_id: at.workspace } as never).catch(() => {});
  const missed = [
    await at.says('Written during the cut'),
    await at.says('And one more'),
    await at.says('A new customer writes too', {}, second),
  ];
  live.server.stopListing(false);

  // 3. The alert goes to the named person, once, and Today shows it with the person's name.
  await watchHealth((clock += 600_000));
  for (let turn = 0; turn < 4; turn++) {
    await query(at.workspace, "update jobs set run_at=now() where failed_at is null and kind='health.tell'");
    await runJobs(handlers, 64);
  }
  expect(await troubles()).toEqual(['channel']);
  expect((await readWorkspace(at.owner.id, at.workspace)).care!.alerts!.people).toMatchObject([
    { name: 'Inbox lead' },
  ]);
  expect(await told()).toEqual(['needs-attention']);
  expect(await letters(at.owner.email)).toEqual([]);

  // 4. It is connected again, and the next rounds read what was missed.
  await channelSettings(
    at.owner.id,
    at.workspace,
    channelAction.parse({
      action: 'connect-whatsapp',
      name: 'Shop number',
      phone: at.inbox.phone_number,
      phoneNumberId: '123456789',
      businessAccountId: '987654321',
      token: 'synthetic-provider-token',
      appSecret: 'a1b2c3d4'.repeat(4),
      number: { use: 'unused' },
    }),
  );
  await round();
  await round();
  expect(await troubles()).toEqual([]);
  expect(await told()).toEqual(['attention-over', 'needs-attention']);

  // 5. The late notices arrive after all, some of them twice.
  for (const { event } of [...missed, missed[0], before]) await at.deliver(event);
  await round();
  expect(await kept()).toEqual([
    'Before the cut',
    'Written during the cut',
    'And one more',
    'A new customer writes too',
  ]);
  // The history stayed on the same channel, with one chat and one customer for each person.
  expect(await query(at.workspace, "select id,state from channels where kind<>'test'")).toEqual([
    { id: channel, state: 'connected' },
  ]);
  expect(await query(at.workspace, 'select 1 from conversations where channel_id is not null')).toHaveLength(
    2,
  );
  expect(await told()).toEqual(['attention-over', 'needs-attention']);

  // 6. Answers leave again, once each.
  const [{ id: conversation, latest }] = await query<{ id: string; latest: string }>(
    at.workspace,
    `select c.id,(select m.id from messages m where m.conversation_id=c.id order by m.external_id desc limit 1) latest
     from conversations c where c.channel_id is not null order by c.created_at limit 1`,
  );
  await actWorkspace(at.owner, at.workspace, {
    action: 'reply',
    conversation,
    text: 'We are back',
    lastMessage: latest,
    request: crypto.randomUUID(),
  });
  await live.work();
  await round();
  expect(live.sentTimes('We are back')).toBe(1);
});
