import { expect, test } from '@playwright/test';
import { asOwner, person, type User, takesTurns } from './people';
import { sales, sell } from './commerce';
import { fakeAi, noFindings, draftOf } from './fake-ai';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { calibrations } from '../src/ai/calibration';
import { checkReply } from '../src/ai/checks';
import { draftReply, passOn } from '../src/ai/drafts';
import { agentProfile, profileAction } from '../src/ai/profile';
import { actReview, readReviews, reviewAction, reviewFilters } from '../src/ai/reviews';
import { aiAction, aiSettings } from '../src/ai/settings';
import { agentTopics, readExamples, topicAction } from '../src/ai/topics';
import { actTranscript, transcriptAction } from '../src/ai/transcripts';
import { accountAction, actAccount } from '../src/accounts';
import { listAttachments } from '../src/attachments';
import { actExports, buildExport, openExport, readExports } from '../src/exports';
import { readBilling } from '../src/billing';
import { readClient, scopes } from '../src/client-api';
import { businessData } from '../src/closure';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { listInbox } from '../src/inbox';
import { commerceKey } from '../src/integrations';
import { enqueue, runJobs } from '../src/jobs';
import { follow, present } from '../src/live';
import { receiveMerchant, signMerchant } from '../src/merchant';
import { listOffers } from '../src/offers';
import { broadcastAction, broadcasts } from '../src/broadcasts';
import { previewManual, previewMessage } from '../src/outreach-manual';
import {
  historyFilters,
  outreachHistory,
  type OutreachSettings,
  outreachSettings,
  outreachSettingsAction,
} from '../src/outreach-settings';
import { readPayPage } from '../src/pay';
import { tenantTables } from '../src/postgres';
import { changeContact, listContacts, readContact, readConversation } from '../src/records';
import { readRepairs } from '../src/repair';
import { campaignReport } from '../src/reports/campaigns';
import { labelAction, labels } from '../src/labels';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { recordFilters, reportRecords } from '../src/reports/records';
import { actSpend, spendAction, type SpendPreview } from '../src/reports/spend';
import { savedReplies } from '../src/saved-replies';
import { savedViews } from '../src/saved-views';
import { salesStages, stageAction } from '../src/stages';
import { actions, actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

const phone = '+201005550123';
const act = (user: User, workspace: string, data: object) =>
  actWorkspace(user, workspace, actions.parse(data)) as Promise<any>;

const waitingOnes = historyFilters.parse({ view: 'history', when: 'planned' });

const wordsOf = (mark: string) => ({
  ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'advisor', roleAr: 'مستشار' },
  ...{ brandEn: `${mark} brand`, brandAr: `${mark} brand`, tone: `${mark} tone` },
  ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '' },
  ...{ language: null, dialect: 'standard' },
});
const topicOf = (mark: string) => ({
  ...{ action: 'topic', nameEn: `${mark} topic`, nameAr: `${mark} topic`, about: `${mark} about` },
});

/** Two businesses that share a buyer phone, an order number and a SKU, and differ in everything that must stay private. */
const newBroadcast = (mark: string) => ({
  action: 'save',
  revision: null,
  name: `${mark} broadcast`,
  channel: null,
  audience: {
    ...{ language: 'any', labels: [], interests: [], fields: [], countries: [], stages: [] },
    ...{ bought: 'any', product: null, wroteWithin: null, silentFor: null },
  },
  en: `${mark} news`,
  ar: `${mark} news`,
  templates: {},
  due: null,
  perMinute: 30,
});
async function business(owner: User, template: 'education' | 'retail', mark: string) {
  const { id } = await act(owner, '', {
    action: 'create',
    name: `${mark} business`,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template,
  });
  const contact = (await listContacts(owner.id, id, {})).rows[0].id;
  const conversation = (await readContact(owner.id, id, contact)).contact.conversations[0].id;
  await scoped(owner.id, id, async (tx) => {
    await tx.query('update contacts set name=$1', [`${mark} buyer`]);
    await tx.query("update contact_identities set value=$1 where kind='phone'", [phone]);
    await tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,$2,$3,'incoming',$4)`,
      [id, crypto.randomUUID(), conversation, `${mark} message`],
    );
    await tx.query(
      "insert into saved_replies (workspace_id,id,title,language,body) values ($1,$2,$3,'en',$3)",
      [id, crypto.randomUUID(), `${mark} reply`],
    );
    await enqueue(tx, id, 'isolation.probe', 'SHARED');
  });
  const tag = { action: 'create', name: `${mark} label`, colour: '#1f6f8b' };
  const label = (await labels(owner.id, id, labelAction.parse(tag))).rows[0].id;
  await changeContact(owner.id, id, contact, { action: 'add-label', label });
  const { products } = (await readWorkspace(owner.id, id)) as any;
  const deal = await act(owner, id, { action: 'opportunity', conversation, name: `${mark} deal` });
  await act(owner, id, {
    action: 'followup',
    opportunity: deal.id,
    due: '2040-01-01T10:00:00Z',
    note: `${mark} task`,
  });
  const open = await act(owner, id, { action: 'opportunity', conversation, name: `${mark} open deal` });
  const quote = await act(owner, id, { action: 'quote', opportunity: deal.id, product: products[0].id });
  const { messages } = await readConversation(owner.id, id, conversation);
  await act(owner, id, {
    action: 'reply',
    conversation,
    text: `${mark} checkout ${quote.url}`,
    lastMessage: messages.find(({ text }) => text === `${mark} message`)!.id,
    request: crypto.randomUUID(),
  });
  // A second offer, paid by transfer and waiting for somebody to confirm it.
  const later = await act(owner, id, { action: 'quote', opportunity: open.id, product: products[0].id });
  const { latest } = await readConversation(owner.id, id, conversation);
  await act(owner, id, {
    action: 'reply',
    conversation,
    text: `${mark} second ${later.url}`,
    lastMessage: latest,
    request: crypto.randomUUID(),
  });
  await sell(owner, id, {
    action: 'record-payment',
    ref: later.ref,
    method: 'bank',
    reference: 'TRANSFER-1',
    paidAt: new Date().toISOString(),
    note: `${mark} transfer`,
  });
  const [waiting] = (await readRepairs(owner.id, id)).payments;
  await outreachSettings(
    owner.id,
    id,
    outreachSettingsAction.parse({
      action: 'save-workflow',
      on: true,
      kind: 'unanswered',
      delay: 1440,
      acts: 'send',
      channels: [],
      en: `${mark} nudge`,
      ar: `${mark} nudge`,
      templates: {},
    }),
  );
  await outreachSettings(
    owner.id,
    id,
    outreachSettingsAction.parse({
      action: 'save-policy',
      policy: {
        quietFrom: '00:00',
        quietTo: '00:00',
        perDay: 5,
        perWeek: 9,
        perDeal: 1,
        consent: 'wroteFirst',
      },
    }),
  );
  await act(owner, id, {
    action: 'plan-message',
    conversation,
    due: 'tomorrow',
    text: `${mark} later`,
    request: crypto.randomUUID(),
  });
  const planned = (await outreachHistory(owner.id, id, waitingOnes)).rows[0].id;
  const broadcast = crypto.randomUUID();
  await broadcasts(owner.id, id, broadcastAction.parse({ ...newBroadcast(mark), id: broadcast }));
  await scoped(owner.id, id, async (tx) => {
    const integration = crypto.randomUUID();
    await tx.query(
      "insert into integrations (workspace_id,id,kind,external_id,status) values ($1,$2,'chatwoot',$3,'disconnected')",
      [id, integration, `account-${mark}`],
    );
    await tx.query(
      `insert into channels (workspace_id,id,integration_id,external_id,name) values ($1,gen_random_uuid(),$2,'INBOX-1',$3)`,
      [id, integration, `${mark} inbox`],
    );
  });
  const channel = ((await outreachSettings(owner.id, id)) as OutreachSettings).channels[0].id;
  const csv = `source,campaign,date,amount\ntiktok,${mark} advert,${new Date().toISOString().slice(0, 10)},5`;
  const { revision } = (await actSpend(
    owner.id,
    id,
    spendAction.parse({ action: 'preview', csv }),
  )) as SpendPreview;
  await actSpend(owner.id, id, spendAction.parse({ action: 'commit', csv, revision }));
  const [advert] = (await campaignReport(owner.id, id, { grain: 'day' })).campaigns;
  const pay = async (key: string, workspace = id, event = 'EVENT-1') => {
    const raw = JSON.stringify({
      id: event,
      ref: quote.ref,
      occurredAt: new Date().toISOString(),
      event: 'payment',
      amount: products[0].amount,
      currency: 'GBP',
      orderId: 'ORDER-1',
    });
    const at = String(Math.floor(Date.now() / 1000));
    return receiveMerchant(workspace, at, signMerchant(key, at, raw), raw);
  };
  const key = await scoped('', id, (tx) => commerceKey(tx, id));
  const { stages } = await salesStages(
    owner.id,
    id,
    stageAction.parse({
      action: 'add',
      kind: 'Interested',
      en: `${mark} stage`,
      ar: `${mark} stage`,
      nextEn: `${mark} step`,
      nextAr: null,
    }),
  );
  return {
    owner,
    id,
    mark,
    contact,
    conversation,
    deal: deal.id,
    open: open.id,
    ref: quote.ref as string,
    later: later.ref as string,
    payment: waiting.id,
    planned,
    broadcast,
    channel,
    advert: advert.id!,
    label,
    product: products[0],
    stage: stages.find(({ en }) => en === `${mark} stage`)!.id,
    pay,
    key,
  };
}

test('S1.06 · two businesses with the same phone, order number and SKU never see each other', async () => {
  const [first, second, both] = await Promise.all(
    ['Isolated first', 'Isolated second', 'Works at both'].map(person),
  );
  const a = await business(first, 'education', 'Amber');
  const b = await business(second, 'retail', 'Cobalt');
  expect([a.product.sku, a.product.amount === b.product.amount]).toEqual([b.product.sku, false]);

  await expect(a.pay(b.key!)).rejects.toMatchObject({ status: 401 });
  await expect(b.pay(b.key!, a.id)).rejects.toMatchObject({ status: 401 });
  expect(await b.pay(a.key!, a.id, 'EVENT-0')).toEqual({ status: 'needs_review' });
  expect([await a.pay(a.key!), await b.pay(b.key!)]).toEqual([{ status: 'applied' }, { status: 'applied' }]);

  for (const { id, owner } of [a, b]) {
    await act(owner, id, { action: 'invite', email: both.email, role: 'manager' }).then(({ url }) =>
      act(both, id, { action: 'join', token: url.split('.').at(-1) }),
    );
  }
  const files = new Map<string, string[]>();
  for (const { id, owner } of [a, b]) {
    const ids = [];
    for (const kind of ['sales', 'customers', 'staff'] as const)
      ids.push(
        (
          await actExports(owner.id, id, {
            action: 'request',
            kind,
            filters: { grain: 'day' },
            fullContacts: kind === 'customers',
          })
        ).id,
      );
    files.set(id, ids);
  }
  await runJobs({ 'export.build': buildExport });
  for (const [mine, theirs] of [
    [a, b],
    [b, a],
  ]) {
    for (const reader of [mine.owner, both]) {
      const seen: Record<string, unknown> = {
        summary: { ...(await readWorkspace(reader.id, mine.id)), workspaces: [] },
        inbox: await listInbox(reader.id, mine.id, {}),
        search: await listInbox(reader.id, mine.id, { q: phone }),
        customers: await listContacts(reader.id, mine.id, { q: phone }),
        customer: await readContact(reader.id, mine.id, mine.contact),
        conversation: await readConversation(reader.id, mine.id, mine.conversation),
        report: await overview(reader.id, mine.id, { grain: 'day' }),
        replies: await savedReplies(reader.id, mine.id),
        views: await savedViews(reader.id, mine.id),
        labels: await labels(reader.id, mine.id),
        sales: await sales(reader, mine.id),
        board: await sales(reader, mine.id, { view: 'board' }),
        repairs: await readRepairs(reader.id, mine.id),
        offers: await listOffers(reader.id, mine.id, { conversation: mine.conversation }),
        'follow-ups': await outreachSettings(reader.id, mine.id),
        'planned messages': await outreachHistory(reader.id, mine.id, waitingOnes),
        broadcasts: await broadcasts(reader.id, mine.id),
        'broadcast check': await broadcasts(
          reader.id,
          mine.id,
          broadcastAction.parse({ ...newBroadcast(mine.mark), action: 'preview' }),
        ),
        'pay page': await readPayPage(mine.ref),
        campaigns: await campaignReport(reader.id, mine.id, { grain: 'day' }),
        losses: await lossReport(reader.id, mine.id, { grain: 'day' }),
        records: await reportRecords(reader.id, mine.id, recordFilters.parse({ measure: 'orders' })),
        files: await readExports(reader.id, mine.id),
        stages: await salesStages(reader.id, mine.id),
        ...(reader === mine.owner && {
          contents: await Promise.all(
            files
              .get(mine.id)!
              .map(async (id) => Buffer.from((await openExport(reader.id, mine.id, id)).bytes).toString()),
          ),
        }),
      };
      for (const [name, value] of Object.entries(seen)) {
        const text = JSON.stringify(value);
        for (const secret of [
          theirs.mark,
          theirs.id,
          theirs.contact,
          theirs.conversation,
          theirs.deal,
          theirs.open,
          theirs.ref,
          theirs.later,
          theirs.payment,
          theirs.planned,
          theirs.broadcast,
          theirs.channel,
          theirs.advert,
          theirs.label,
          ...files.get(theirs.id)!,
          theirs.product.id,
          theirs.stage,
        ])
          expect(text, `${name} shows ${theirs.mark}`).not.toContain(secret);
      }
      expect((seen.search as { rows: unknown[] }).rows).toHaveLength(1);
      expect((seen.customers as { rows: unknown[] }).rows).toHaveLength(1);
      const missing = { status: 404 };
      const theirLabel = { action: 'add-label' as const, label: theirs.label };
      await expect(changeContact(reader.id, mine.id, mine.contact, theirLabel)).rejects.toMatchObject(
        missing,
      );
      await expect(readContact(reader.id, mine.id, theirs.contact)).rejects.toMatchObject(missing);
      await expect(readConversation(reader.id, mine.id, theirs.conversation)).rejects.toMatchObject(missing);
      await expect(listAttachments(reader.id, mine.id, theirs.conversation)).rejects.toMatchObject(missing);
      await expect(
        act(reader, mine.id, { action: 'quote', opportunity: mine.open, product: theirs.product.id }),
      ).rejects.toMatchObject(missing);
      await expect(
        listOffers(reader.id, mine.id, { conversation: theirs.conversation }),
      ).rejects.toMatchObject(missing);
      await expect(openExport(reader.id, mine.id, files.get(theirs.id)![0])).rejects.toMatchObject(missing);
      await expect(
        actSpend(reader.id, mine.id, { action: 'link', campaign: theirs.advert, key: 'x' }),
      ).rejects.toMatchObject(missing);
      const message = { conversation: theirs.conversation, due: 'tomorrow', text: 'Hello' };
      for (const action of [
        { action: 'plan-message', request: crypto.randomUUID(), ...message },
        {
          ...{ action: 'agree-followup', request: crypto.randomUUID(), ...message, due: '2040-01-01T10:00' },
          ...{ timeZone: 'UTC', purpose: 'Any', message: crypto.randomUUID(), replaces: null },
        },
        { action: 'cancel-message', id: theirs.planned },
        { action: 'resolve', conversation: theirs.conversation },
        { action: 'reopen', conversation: theirs.conversation },
        { action: 'hold', conversation: theirs.conversation, on: true },
        { action: 'intent', opportunity: theirs.open, intent: 'buy' },
        { action: 'exclude', opportunity: theirs.open, as: 'support', reason: 'Not a sale' },
        { action: 'include', opportunity: theirs.open },
      ])
        await expect(act(reader, mine.id, action), action.action).rejects.toMatchObject(missing);
      for (const action of [
        { action: 'save', id: theirs.stage, en: 'Taken', ar: 'Taken', nextEn: null, nextAr: null },
        { action: 'hide', id: theirs.stage },
        { action: 'show', id: theirs.stage },
      ])
        await expect(
          salesStages(reader.id, mine.id, stageAction.parse(action)),
          action.action,
        ).rejects.toMatchObject(missing);
      // The same answer as for a stage that is hidden here, so it says nothing about the other business.
      await expect(
        act(reader, mine.id, { action: 'stage', opportunity: mine.open, stage: theirs.stage }),
      ).rejects.toMatchObject({ code: 'stageHidden' });
      await expect(
        previewManual(reader.id, mine.id, previewMessage.parse({ action: 'preview-message', ...message })),
      ).rejects.toMatchObject(missing);
      await expect(
        outreachSettings(
          reader.id,
          mine.id,
          outreachSettingsAction.parse({ action: 'pause', target: `channel:${theirs.channel}`, on: true }),
        ),
      ).rejects.toMatchObject(missing);
      const revision = '2026-01-01T00:00:00.000000Z';
      for (const action of [
        { action: 'approve', id: theirs.broadcast, revision },
        { action: 'ask', id: theirs.broadcast, revision },
        { action: 'stop', id: theirs.broadcast },
        { action: 'discard', id: theirs.broadcast },
        { action: 'test', id: theirs.broadcast, contact: mine.contact, request: crypto.randomUUID() },
        { ...newBroadcast(mine.mark), action: 'save', id: crypto.randomUUID(), channel: theirs.channel },
      ])
        if (action.action !== 'approve' || reader === mine.owner)
          await expect(
            broadcasts(reader.id, mine.id, broadcastAction.parse(action)),
            action.action,
          ).rejects.toMatchObject(missing);
      for (const action of ['find', 'ask'])
        await expect(
          actAccount(
            reader.id,
            mine.id,
            accountAction.parse({
              action,
              contact: theirs.contact,
              ...(action === 'find' && { identity: crypto.randomUUID() }),
            }),
          ),
        ).rejects.toMatchObject(missing);
      for (const action of [
        { action: 'complete-order', ref: theirs.ref },
        { action: 'dispatch', ref: theirs.ref },
        { action: 'record-refund', ref: theirs.ref, amount: 1, reference: 'BACK-1', reason: 'Test' },
        { action: 'count-stock', product: theirs.product.id, stock: 1 },
      ])
        await expect(sell(reader, mine.id, action), action.action).rejects.toMatchObject(missing);
      // The same answer as for a payment that somebody already decided, so it says nothing about the other business.
      await expect(
        sell(reader, mine.id, { action: 'review-payment', payment: theirs.payment, approve: true }),
      ).rejects.toMatchObject({ code: 'closed' });
      expect((await readWorkspace(reader.id, mine.id, { order: theirs.ref })).active?.id).toBe(mine.id);
    }
    await expect(readWorkspace(mine.owner.id, theirs.id)).rejects.toMatchObject({ status: 403 });
  }

  // Open screens: a change in one business is heard there and nowhere else, even by someone who works at both.
  const heard: Record<string, string[]> = { a: [], b: [], both: [], intruder: [] };
  const refused: unknown[] = [];
  const stops = await Promise.all(
    (
      [
        ['a', a.owner, a.id],
        ['b', b.owner, b.id],
        ['both', both, a.id],
        ['intruder', b.owner, a.id],
      ] as const
    ).map(([name, reader, workspace]) =>
      follow(
        reader.id,
        workspace,
        (update) => heard[name].push(...update.messages, ...update.presence),
        (reason) => refused.push(reason),
        10,
      ),
    ),
  );
  try {
    await present(b.owner.id, b.id, b.conversation, true);
    await expect.poll(() => heard.b).toContain(b.conversation);
    await present(a.owner.id, a.id, a.conversation, true);
    await expect
      .poll(() => heard.a.includes(a.conversation) && heard.both.includes(a.conversation))
      .toBe(true);
    await expect.poll(() => refused).toMatchObject([{ status: 403 }]);
    expect(JSON.stringify([heard.a, heard.both, heard.intruder])).not.toContain(b.conversation);
    expect(heard.b).not.toContain(a.conversation);
    expect(heard.intruder).toEqual([]);
    await expect(present(b.owner.id, a.id, a.conversation, true)).rejects.toMatchObject({ status: 403 });
  } finally {
    stops.forEach((stop) => stop());
  }

  // A key reads one business, whatever it asks for and whichever records the two have in common.
  for (const [mine, theirs] of [
    [a, b],
    [b, a],
  ] as const) {
    const { secret } = await developers(
      mine.owner.id,
      mine.id,
      developerAction.parse({
        action: 'new-key',
        name: 'Website',
        scopes: scopes.filter((scope) => scope.endsWith(':read')),
        days: 30,
      }),
    );
    const ask = (name: string, item?: string) =>
      readClient(
        new Request(`http://127.0.0.1/api/v1/${name}`, {
          headers: { host: '127.0.0.1', authorization: `Bearer ${secret}` },
        }),
        name,
        item,
      );
    for (const name of ['contacts', 'conversations', 'opportunities', 'orders']) {
      const page = JSON.stringify(await ask(name));
      expect(page, name).toContain('"id"');
      for (const own of [theirs.id, theirs.contact, theirs.conversation, theirs.product.id])
        expect(page, name).not.toContain(own);
    }
    await expect(ask('contacts', theirs.contact)).rejects.toMatchObject({ status: 404 });
    for (const attempt of [
      () => developers(mine.owner.id, theirs.id),
      () => businessData(mine.owner.id, theirs.id),
      () => businessData(mine.owner.id, theirs.id, { action: 'close', name: 'Any' }),
      () => readBilling(mine.owner.id, theirs.id),
      () => actExports(mine.owner.id, theirs.id, { action: 'business' }),
    ])
      await expect(attempt()).rejects.toMatchObject({ status: 403 });
    await expect(
      businessData(mine.owner.id, mine.id, { action: 'forget', contact: theirs.contact }),
    ).rejects.toMatchObject({ status: 404 });
  }

  // Every tenant table, read without any filter of its own. A table added later is covered the day it is listed.
  const filled = [];
  for (const [mine] of [[a], [b]])
    for (const table of tenantTables) {
      const { rows } = await scoped(mine.owner.id, mine.id, (tx) =>
        tx.query<{ total: number; foreign: number }>(
          `select count(*)::int total,count(*) filter (where ${table === 'workspaces' ? 'id' : 'workspace_id'}<>$1)::int "foreign" from ${table}`,
          [mine.id],
        ),
      );
      expect(rows[0].foreign, table).toBe(0);
      if (rows[0].total) filled.push(table);
    }
  expect(new Set(filled).size).toBeGreaterThan(15);

  const jobs: Record<string, number[]> = {};
  await runJobs({
    'isolation.probe': async ({ workspace_id: workspace }) => {
      const { rows } = await scoped('', workspace, (tx) =>
        tx.query<{ amount: number }>('select amount from products'),
      );
      jobs[workspace] = rows.map(({ amount }) => amount);
    },
  });
  expect(jobs).toEqual({ [a.id]: [a.product.amount], [b.id]: [b.product.amount] });
});

test('4.02 and 4.09 · AI reads one business only, whichever business shares its service, buyer or SKU', async () => {
  const [first, second] = await Promise.all(['Model first', 'Model second'].map(person));
  const a = await business(first, 'education', 'Crimson');
  const b = await business(second, 'retail', 'Teal');
  const service = await fakeAi();
  try {
    const parts = [];
    for (const { owner, id, mark, conversation, channel } of [a, b]) {
      const ai = (fields: object) => aiSettings(owner.id, id, aiAction.parse(fields));
      await ai({
        action: 'connect',
        purpose: 'text',
        provider: 'compatible',
        endpoint: service.address,
        key: service.key,
        model: 'steady-1',
        agreed: true,
      });
      await ai({
        action: 'save',
        drafts: true,
        voice: false,
        checks: 'silent',
        arabic: 'egyptian',
        textCap: 1_000_000,
        speechMinutes: 60,
      });
      await approvedAnswers(
        owner.id,
        id,
        answerAction.parse({ action: 'save', kind: 'faq', title: 'Opening', body: `${mark} answer` }),
      );
      const words = wordsOf(mark);
      await asOwner("update channels set kind='whatsapp' where id=$1", [channel]);
      for (const at of [null, channel])
        await agentProfile(
          owner.id,
          id,
          profileAction.parse({ action: 'publish', channel: at, seen: null, words }),
        );
      const { id: team } = await act(owner, id, { action: 'team', name: `${mark} team`, members: [] });
      const { topics } = await agentTopics(
        owner.id,
        id,
        topicAction.parse({ ...topicOf(mark), route: 'agent' }),
      );
      const file = crypto.randomUUID();
      const { latest } = await readConversation(owner.id, id, conversation);
      await scoped(owner.id, id, async (tx) => {
        await tx.query(
          `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,voice,message_id,ready_at)
           values ($1,$2,$3,$4,'note.ogg','audio/ogg',10,true,$5,now())`,
          [id, file, conversation, owner.id, latest],
        );
      });
      await actTranscript(
        owner.id,
        id,
        transcriptAction.parse({ action: 'save-transcript', file, text: `${mark} words cost £1` }),
      );
      parts.push({ file, message: latest!, topic: topics[0].id, draft: '', team });
    }
    service.reply = ({ prompt }) =>
      prompt.startsWith('Facts') ? noFindings : { ...draftOf('Hello'), topic: 'T1' };
    for (let round = 0; round < 10; round++) {
      const { rows } = await asOwner(
        "update jobs set run_at=now() where kind='reply.check' and failed_at is null returning id",
      );
      if (!rows.length) break;
      await runJobs({ 'reply.check': checkReply });
    }
    for (const [index, mine, theirs] of [
      [0, a, b],
      [1, b, a],
    ] as const) {
      const other = parts[1 - index];
      service.asked.length = 0;
      parts[index].draft = (await draftReply(mine.owner.id, mine.id, { conversation: mine.conversation })).id;
      const [{ system, prompt }] = service.asked;
      expect(system).toContain(`${mine.mark} brand`);
      expect(prompt).toContain(`${mine.mark} topic`);
      expect(prompt).toContain(`${mine.mark} answer`);
      // The mark is also the buyer's name, which never leaves the business.
      expect(prompt).toContain('[customer] words');
      const found = await readReviews(mine.owner.id, mine.id, reviewFilters.parse({}));
      expect(JSON.stringify(found)).toContain(`${mine.mark} words`);
      const seen = JSON.stringify([
        system,
        prompt,
        found,
        await approvedAnswers(mine.owner.id, mine.id),
        await aiSettings(mine.owner.id, mine.id),
        await calibrations(mine.owner.id, mine.id),
        await agentProfile(mine.owner.id, mine.id),
        await agentTopics(mine.owner.id, mine.id),
        await readExamples(mine.owner.id, mine.id, parts[index].topic),
      ]);
      for (const secret of [
        ...[theirs.mark, theirs.id, theirs.conversation, theirs.contact, theirs.channel],
        ...[other.file, other.topic, other.team],
      ])
        expect(seen).not.toContain(secret);

      const missing = { status: 404 };
      const [finding] = (await readReviews(theirs.owner.id, theirs.id, reviewFilters.parse({}))).rows[0]
        .findings;
      const { answers } = await approvedAnswers(theirs.owner.id, theirs.id);
      const calls = service.calls;
      for (const [name, attempt] of Object.entries({
        draft: () => draftReply(mine.owner.id, mine.id, { conversation: theirs.conversation }),
        words: () =>
          actTranscript(
            mine.owner.id,
            mine.id,
            transcriptAction.parse({ action: 'save-transcript', file: other.file, text: 'Mine' }),
          ),
        decision: () =>
          actReview(
            mine.owner.id,
            mine.id,
            reviewAction.parse({
              action: 'decide',
              review: finding.id,
              decision: 'accepted',
              reason: 'Mine',
            }),
          ),
        clear: () =>
          actReview(mine.owner.id, mine.id, { action: 'clear', message: other.message, reason: 'Mine' }),
        answer: () =>
          approvedAnswers(
            mine.owner.id,
            mine.id,
            answerAction.parse({ action: 'retire', answer: answers[0].answer_id }),
          ),
        ...Object.fromEntries(
          [
            { action: 'publish', channel: theirs.channel, seen: null, words: wordsOf(mine.mark) },
            { action: 'restore', channel: theirs.channel, version: 1 },
            { action: 'remove', channel: theirs.channel },
          ].map((action) => [
            `profile ${action.action}`,
            () => agentProfile(mine.owner.id, mine.id, profileAction.parse(action)),
          ]),
        ),
        ...Object.fromEntries(
          [
            { ...topicOf(mine.mark), id: other.topic, route: 'agent' },
            { ...topicOf('Other'), route: 'team', team: other.team, helperEn: 'Desk', helperAr: 'Desk' },
            { action: 'archive', id: other.topic },
            { action: 'approve', id: other.topic },
            { action: 'withdraw', id: other.topic },
            { action: 'judge', draft: other.draft || crypto.randomUUID(), right: true },
          ].map((action, at) => [
            `topic ${at}`,
            () => agentTopics(mine.owner.id, mine.id, topicAction.parse(action)),
          ]),
        ),
        examples: () => readExamples(mine.owner.id, mine.id, other.topic),
        pass: () => passOn(mine.owner.id, mine.id, other.draft || crypto.randomUUID()),
        priority: () =>
          act(mine.owner, mine.id, {
            action: 'priority',
            conversation: theirs.conversation,
            priority: 'high',
          }),
      }))
        await expect(attempt(), name).rejects.toMatchObject(missing);
      expect(service.calls).toBe(calls);
      await expect(aiSettings(mine.owner.id, theirs.id)).rejects.toMatchObject({ status: 403 });
    }
  } finally {
    await service.stop();
  }
});
