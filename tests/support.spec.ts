import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { asOwner, operator, person, type User, takesTurns } from './people';
import { readActivity } from '../src/activity';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { agentTests } from '../src/ai/agent-tests';
import { calibrations } from '../src/ai/calibration';
import { draftReply, passOn } from '../src/ai/drafts';
import { agentProfile } from '../src/ai/profile';
import { actReview, readReviews, reviewFilters } from '../src/ai/reviews';
import { aiSettings } from '../src/ai/settings';
import { agentTopics, readExamples } from '../src/ai/topics';
import { actTranscript } from '../src/ai/transcripts';
import { quality } from '../src/quality';
import { approvedLinks, linkAction } from '../src/approved-links';
import { attachImage, listAttachments } from '../src/attachments';
import { branding } from '../src/branding';
import { actConversions, conversionFilters, readConversions } from '../src/conversions';
import { conversationConsent } from '../src/consent';
import { readAttendance, readTeamAttendance } from '../src/attendance';
import { readBilling } from '../src/billing';
import { businessData } from '../src/closure';
import { scoped } from '../src/db';
import { developers } from '../src/developers';
import { identity } from '../src/identity';
import { imageLibrary, uploadImage, viewImage } from '../src/library';
import { listInbox } from '../src/inbox';
import { runJobs } from '../src/jobs';
import { actConsole, readConsole } from '../src/operators';
import { actMatch } from '../src/merges';
import { changeContact, listContacts, readContact, readConversation } from '../src/records';
import { cancelReset, finishResets, resetMember, waitingResets } from '../src/recovery';
import { broadcasts } from '../src/broadcasts';
import { previewManual, previewMessage } from '../src/outreach-manual';
import { historyFilters, outreachHistory, outreachSettings } from '../src/outreach-settings';
import { overview } from '../src/reports/overview';
import { actExports, readExports } from '../src/exports';
import { savedReplies } from '../src/saved-replies';
import { savedViews } from '../src/saved-views';
import { salesStages } from '../src/stages';
import { actCase, caseAction, caseCategories, caseFilters, readCases } from '../src/cases';
import { notifyOwners, supportAccess } from '../src/support';
import { actions, actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

test.describe.configure({ mode: 'serial' });

const mailbox = async () => {
  process.env.CRM_LOCAL_AUTH_MAIL_DIR ||= await mkdtemp(join(tmpdir(), 'crm-support-'));
  const folder = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  return Promise.all(
    (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
  );
};
const mailTo = async (email: string, purpose: string) =>
  (await mailbox()).filter((mail) => mail.to === email && mail.purpose === purpose);
const create = async (owner: User, name: string) =>
  (
    (await actWorkspace(owner, '', {
      action: 'create',
      name,
      locale: 'en',
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'education',
    })) as { id: string }
  ).id;
const reason = 'The owner reports that offers do not open';
const denied = { status: 403 };

test('S1.08 · the console shows totals and job states, and nobody else can open it', async () => {
  const [owner, staff] = [await person('Console client'), await operator('Console operator')];
  const id = await create(owner, 'Counted business');
  await scoped(owner.id, id, (tx) =>
    tx.query(
      "insert into jobs (workspace_id,kind,subject,failed_at,last_error,attempts) values ($1,'chatwoot.provision','secret-subject',now(),'Refused',8)",
      [id],
    ),
  );
  const seen = await readConsole(staff.id);
  expect(seen.clients.find((client) => client.id === id)).toMatchObject({
    name: 'Counted business',
    staff: 1,
    conversations: 1,
    active_week: 1,
    failed_jobs: 1,
    messaging: false,
  });
  const job = seen.failed.find(({ workspace_id }) => workspace_id === id)!;
  expect(job).toMatchObject({ kind: 'chatwoot.provision', attempts: 8, last_error: 'Refused' });
  const { contact, messages } = await readConversation(
    owner.id,
    id,
    (await listInbox(owner.id, id, {})).rows[0].conversation,
  );
  const text = JSON.stringify(seen);
  for (const hidden of ['secret-subject', contact.name, messages[0].text, owner.email])
    expect(text).not.toContain(hidden);

  const outside = await readConsole(owner.id);
  expect([outside.clients, outside.failed, outside.owners, outside.health]).toEqual([[], [], [], undefined]);
  for (const relation of ['messages', 'contacts', 'contact_identities', 'attachments', 'orders', 'quotes'])
    expect(
      (
        await asOwner("select has_any_column_privilege('crm_operator_reader',$1,'select') readable", [
          relation,
        ])
      ).rows,
      relation,
    ).toEqual([{ readable: false }]);

  await actConsole(staff, { action: 'retry-job', workspace: id, job: job.id });
  await expect(actConsole(staff, { action: 'retry-job', workspace: id, job: job.id })).rejects.toMatchObject({
    code: 'jobGone',
  });
  expect((await readConsole(staff.id)).clients.find((client) => client.id === id)).toMatchObject({
    failed_jobs: 0,
    waiting_jobs: 1,
  });
});

test('S1.08 · support gets in only with a reason and approval, reads without changing, and runs out', async () => {
  await mailbox();
  const [owner, otherOwner] = await Promise.all(['Support client', 'Uninvolved client'].map(person));
  const staff = await operator('Support operator');
  const [id, elsewhere] = [
    await create(owner, 'Helped business'),
    await create(otherOwner, 'Uninvolved business'),
  ];
  const conversation = (await listInbox(owner.id, id, {})).rows[0].conversation;
  const contact = (await readConversation(owner.id, id, conversation)).contact;
  const ask = () => actConsole(staff, { action: 'request-support', workspace: id, reason, hours: 2 });

  await ask();
  await expect(ask()).rejects.toMatchObject({ code: 'supportOpen' });
  await runJobs({ 'support.notify': notifyOwners });
  expect(await mailTo(owner.email, 'support-request')).toHaveLength(1);
  await expect(readWorkspace(staff.id, id)).rejects.toMatchObject(denied);
  await expect(supportAccess(staff.id, id)).rejects.toMatchObject(denied);
  expect((await readWorkspace(owner.id, id)).support).toEqual({ requests: 1 });

  const [request] = (await supportAccess(owner.id, id)).grants;
  expect(request).toMatchObject({
    state: 'waiting',
    reason,
    hours: 2,
    operator_name: 'Support operator',
    opened: [],
  });
  await expect(supportAccess(staff.id, id, { action: 'approve', grant: request.id })).rejects.toMatchObject(
    denied,
  );
  await expect(
    supportAccess(otherOwner.id, elsewhere, { action: 'approve', grant: request.id }),
  ).rejects.toMatchObject({ code: 'supportClosed' });
  await supportAccess(owner.id, id, { action: 'approve', grant: request.id });

  const inside = await readWorkspace(staff.id, id);
  expect(inside.active).toMatchObject({ id, role: 'support' });
  expect(inside.support).toMatchObject({ grant: request.id });
  expect(Date.parse(inside.support!.until!) - Date.now()).toBeLessThanOrEqual(2 * 3600_000);
  expect([inside.staff, inside.invitations, inside.setup]).toEqual([[], [], null]);
  expect((await readConversation(staff.id, id, conversation)).messages.length).toBeGreaterThan(0);
  expect((await listContacts(staff.id, id, {})).rows).toHaveLength(1);
  await readContact(staff.id, id, contact.id);
  expect((await readCases(staff.id, id, caseFilters.parse({}))).rows).toEqual([]);
  await expect(readWorkspace(staff.id, elsewhere)).rejects.toMatchObject(denied);

  const uuid = crypto.randomUUID();
  const attempts: Record<string, object> = {
    opportunity: { conversation, name: 'Extra' },
    business: { name: 'Taken', senderName: null, locale: 'en', currency: 'GBP', timeZone: 'UTC' },
    'escalation-policy': {
      policy: inside.escalationPolicy ?? {
        hours: [],
        holidays: [],
        warningMinutes: 5,
        escalationMinutes: 10,
      },
    },
    product: { name: 'Item', sku: 'X', amount: 100 },
    'fulfil-limit': { minutes: 60 },
    'attribution-window': { days: 30 },
    stage: { opportunity: uuid, stage: 'Interested' },
    'undo-stage': { opportunity: uuid },
    intent: { opportunity: uuid, intent: 'buy' },
    exclude: { opportunity: uuid, as: 'duplicate', reason: 'Asked twice' },
    include: { opportunity: uuid },
    quote: { opportunity: uuid, product: uuid },
    followup: { opportunity: uuid, due: 'tomorrow', note: 'Call' },
    complete: { task: uuid, outcome: 'reached' },
    'cancel-task': { task: uuid, reason: 'Not needed' },
    'reassign-tasks': { tasks: [uuid], to: owner.id, reason: 'Holiday' },
    'deal-owner': { opportunity: uuid, to: owner.id, reason: 'Holiday' },
    reply: { conversation, text: 'Hello', lastMessage: null, request: uuid, private: false, offers: [] },
    'sandbox-payment': { ref: '0'.repeat(32) },
    invite: { email: 'x@example.test', role: 'agent' },
    'cancel-invitation': { invitation: uuid },
    revoke: { member: owner.id },
    'reset-authenticator': { member: owner.id },
    'password-link': { member: owner.id },
    'read-link-notice': { notice: uuid },
    'read-removal': { channel: uuid },
    assign: { conversation, member: owner.id },
    team: { name: 'Team', members: [] },
    'member-scope': { member: owner.id, scope: 'workspace' },
    member: { member: owner.id, permissions: [] },
    'transfer-ownership': { member: owner.id, name: 'Any' },
    'archive-team': { team: uuid },
    'restore-team': { team: uuid },
    pipeline: { pipeline: 'retail' },
    'skip-setup': { step: 'team', skip: true },
    'test-channel': {},
    'finish-setup': {},
    take: { conversation },
    'restart-agent': { conversation },
    'agent-notes': { conversation, version: 0, intent: null, details: [], product: null, followup: null },
    delivery: { message: uuid, step: 'resend' },
    'fetch-file': { file: uuid },
    'heard-from': { conversation, source: 'friend' },
    away: { away: true },
    'start-shift': {},
    'start-break': {},
    'end-break': {},
    'end-shift': {},
    'ask-correction': {
      shift: uuid,
      startedAt: '2026-03-04T09:00:00Z',
      endedAt: '2026-03-04T17:00:00Z',
      breaks: [],
      reason: 'Any',
    },
    'decide-correction': { correction: uuid, approve: true, reason: 'Any' },
    'attendance-policy': { policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 } },
    languages: { member: owner.id, languages: ['en'] },
    'read-notices': {},
    'product-details': { product: uuid, validFor: 'P3M' },
    routing: { autoAssign: false, awayReply: { on: false, en: '', ar: '' } },
    'plan-message': { conversation, due: 'tomorrow', text: 'Hello', request: uuid },
    'agree-followup': {
      conversation,
      due: '2040-01-01T10:00',
      timeZone: 'UTC',
      purpose: 'Any',
      message: uuid,
      text: 'Hello',
      request: uuid,
      replaces: null,
    },
    'cancel-message': { id: uuid },
    digest: { on: true },
    'phone-notices': { names: true },
    alerts: { contact: null, lateFollowups: 5 },
    resolve: { conversation },
    reopen: { conversation },
    hold: { conversation, on: true },
    priority: { conversation, priority: 'high' },
  };
  const names = actions.options.map(
    (option) => (option as unknown as { shape: { action: { value: string } } }).shape.action.value,
  );
  for (const name of names.filter((value) => !['create', 'join'].includes(value))) {
    expect(attempts, `${name} needs a support check`).toHaveProperty(name);
    await expect(
      actWorkspace(staff, id, { action: name, ...attempts[name] } as never),
      name,
    ).rejects.toMatchObject(denied);
  }
  const closed: Record<string, () => Promise<unknown>> = {
    activity: () => readActivity(staff.id, id, {}),
    export: () => readExports(staff.id, id),
    report: () => overview(staff.id, id, { grain: 'day' }),
    consent: () => conversationConsent(staff.id, id, conversation),
    files: () => listAttachments(staff.id, id, conversation),
    contact: () => changeContact(staff.id, id, contact.id, { action: 'add-phone', value: '+201005550100' }),
    'same person': () => actMatch(staff.id, id, contact.id, { action: 'apart', other: uuid }),
    look: () => branding(staff.id, id),
    replies: () => savedReplies(staff.id, id),
    views: () => savedViews(staff.id, id),
    stages: () => salesStages(staff.id, id),
    'case categories': () => caseCategories(staff.id, id),
    'open a case': () =>
      actCase(
        staff.id,
        id,
        caseAction.parse({
          action: 'open',
          conversation,
          category: uuid,
          note: 'Bent wheel',
          due: 'tomorrow',
        }),
      ),
    'follow-ups': () => outreachSettings(staff.id, id),
    broadcasts: () => broadcasts(staff.id, id),
    'follow-up history': () => outreachHistory(staff.id, id, historyFilters.parse({ view: 'history' })),
    'message preview': () =>
      previewManual(
        staff.id,
        id,
        previewMessage.parse({ action: 'preview-message', conversation, due: 'tomorrow', text: 'Hello' }),
      ),
    'sales reported to Meta': () => readConversions(staff.id, id, conversionFilters.parse({})),
    'stop reporting to Meta': () => actConversions(staff, id, { action: 'remove' }),
    'AI settings': () => aiSettings(staff.id, id),
    'AI pause': () => aiSettings(staff.id, id, { action: 'pause', paused: true }),
    'AI accuracy': () => calibrations(staff.id, id),
    'AI accuracy test': () => calibrations(staff.id, id, true),
    'agent test': () => agentTests(staff.id, id),
    'agent test to start': () => agentTests(staff.id, id, { action: 'start' }),
    'approved answers': () => approvedAnswers(staff.id, id),
    'reply to approve': () =>
      approvedAnswers(
        staff.id,
        id,
        answerAction.parse({ action: 'save', kind: 'faq', title: 'Hours', body: 'Always open' }),
      ),
    'approved links': () => approvedLinks(staff.id, id),
    'link to approve': () =>
      approvedLinks(
        staff.id,
        id,
        linkAction.parse({
          ...{ action: 'save', purpose: 'level', title: 'Level test', url: 'https://school.example/level' },
          ...{ needs: null, product: null },
        }),
      ),
    'picture library': () => imageLibrary(staff.id, id),
    'picture to retire': () => imageLibrary(staff.id, id, { action: 'retire', image: uuid }),
    'picture to approve': () =>
      uploadImage(
        new Request('http://ignored.test/', {
          method: 'POST',
          headers: {
            'x-details': encodeURIComponent(JSON.stringify({ caption: 'Class photo', products: [uuid] })),
          },
          body: 'any',
        }),
        staff.id,
        id,
      ),
    picture: () => viewImage(staff.id, id, uuid),
    'picture for a chat': () => attachImage(staff.id, id, conversation, uuid),
    'suggested reply': () => draftReply(staff.id, id, { conversation }),
    'chat for another team': () => passOn(staff.id, id, uuid),
    'agent profile': () => agentProfile(staff.id, id),
    'agent profile change': () => agentProfile(staff.id, id, { action: 'discard', channel: null }),
    'agent topics': () => agentTopics(staff.id, id),
    'agent mode': () => agentTopics(staff.id, id, { action: 'mode', mode: 'off' }),
    'agent examples': () => readExamples(staff.id, id, uuid),
    'words of a voice note': () =>
      actTranscript(staff.id, id, { action: 'save-transcript', file: uuid, text: 'Hello' }),
    'replies to review': () => readReviews(staff.id, id, reviewFilters.parse({})),
    'own reviewed replies': () => readReviews(staff.id, id, reviewFilters.parse({ state: 'mine' })),
    'quality guide': () => quality(staff.id, id),
    'quality shares': () =>
      quality(staff.id, id, { action: 'shares', staffShare: 0, agentShare: 0, checkShare: 0 }),
    'hours of a person': () => readAttendance(staff.id, id, { person: owner.id }),
    'hours of the team': () => readTeamAttendance(staff.id, id, {}),
    'developer access': () => developers(staff.id, id),
    'plan and invoices': () => readBilling(staff.id, id),
    'business data': () => businessData(staff.id, id),
    'close the business': () => businessData(staff.id, id, { action: 'close', name: 'Any' }),
    'whole business export': () => actExports(staff.id, id, { action: 'business' }),
    'review decision': () => actReview(staff.id, id, { action: 'clear', message: uuid, reason: 'Any' }),
  };
  for (const [name, attempt] of Object.entries(closed))
    await expect(attempt(), name).rejects.toMatchObject(denied);

  const [watched] = (await supportAccess(owner.id, id)).grants;
  expect(watched.state).toBe('live');
  expect(watched.opened.map((row) => row.contact).sort()).toEqual([null, contact.name].sort());

  await scoped(owner.id, id, (tx) =>
    tx.query("update support_grants set expires_at=now()-interval '1 second' where id=$1", [request.id]),
  );
  await expect(readConversation(staff.id, id, conversation)).rejects.toMatchObject(denied);
  expect((await supportAccess(owner.id, id)).grants[0].state).toBe('ended');

  await ask();
  const second = (await supportAccess(owner.id, id)).grants[0];
  await supportAccess(owner.id, id, { action: 'approve', grant: second.id });
  await Promise.all([1, 2, 3].map(() => readWorkspace(staff.id, id)));
  await supportAccess(owner.id, id, { action: 'end', grant: second.id });
  await expect(readWorkspace(staff.id, id)).rejects.toMatchObject(denied);

  await ask();
  const third = (await supportAccess(owner.id, id)).grants[0];
  await supportAccess(owner.id, id, { action: 'approve', grant: third.id });
  await asOwner('delete from operators where user_id=$1', [staff.id]);
  await expect(readWorkspace(staff.id, id)).rejects.toMatchObject(denied);
  const { rows } = await scoped(owner.id, id, (tx) =>
    tx.query<{ action: string }>(
      "select action from tenant_audit where action in ('support.requested','support.approve','support.end','support.opened') order by occurred_at",
    ),
  );
  expect(rows.map(({ action }) => action)).toEqual([
    'support.requested',
    'support.approve',
    'support.opened',
    'support.requested',
    'support.approve',
    'support.end',
    'support.requested',
    'support.approve',
  ]);
});

const enrol = (user: User) =>
  identity(async (tx) => {
    await tx.query('insert into "twoFactor" (id,"userId",secret,"backupCodes") values ($1,$2,$3,$4)', [
      crypto.randomUUID(),
      user.id,
      'x',
      'x',
    ]);
    await tx.query('update "user" set "twoFactorEnabled"=true where id=$1', [user.id]);
    await tx.query(
      `insert into session (id,token,"userId","expiresAt","createdAt","updatedAt","mfaVerified") values ($1,$1,$2,now()+interval '1 hour',now(),now(),true)`,
      [crypto.randomUUID(), user.id],
    );
  });
const access = (user: User) =>
  identity(
    async (tx) =>
      (
        await tx.query<{ enrolled: boolean; sessions: number }>(
          'select "twoFactorEnabled" enrolled,(select count(*)::int from session where "userId"=u.id) sessions from "user" u where id=$1',
          [user.id],
        )
      ).rows[0],
  );

test('S1.04 · an owner resets a colleague, but not someone with privileges elsewhere', async () => {
  await mailbox();
  const [owner, manager, busy] = await Promise.all(
    ['Reset owner', 'Reset manager', 'Busy manager'].map(person),
  );
  const id = await create(owner, 'Reset business');
  await create(busy, 'Their own business');
  await scoped(owner.id, id, async (tx) => {
    for (const member of [manager, busy])
      await tx.query("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'manager',$3)", [
        id,
        member.id,
        member.name,
      ]);
  });
  await expect(resetMember(owner.id, id, manager.id)).rejects.toMatchObject({ code: 'noAuthenticator' });
  await Promise.all([manager, busy, owner].map(enrol));
  await expect(resetMember(manager.id, id, owner.id)).rejects.toMatchObject(denied);
  await expect(resetMember(owner.id, id, owner.id)).rejects.toMatchObject({ status: 404 });
  await expect(resetMember(owner.id, id, busy.id)).rejects.toMatchObject({ code: 'resetNeedsSupport' });
  expect(await access(busy)).toEqual({ enrolled: true, sessions: 1 });
  await resetMember(owner.id, id, manager.id);
  expect(await access(manager)).toEqual({ enrolled: false, sessions: 0 });
  expect(await mailTo(manager.email, 'authenticator-removed')).toHaveLength(1);
});

test('S1.04 · an operator reset waits a day, warns the person, and stops when they object or sign in', async () => {
  await mailbox();
  const staff = await operator('Recovery operator');
  const [lost, objects, returns] = await Promise.all(
    ['Lost phone', 'Still has it', 'Signs in again'].map(person),
  );
  await Promise.all([lost, objects, returns].map(enrol));
  const reset = (user: User) =>
    actConsole(staff, {
      action: 'reset-authenticator',
      email: user.email,
      reason: 'Confirmed by phone with the owner',
    });
  for (const user of [lost, objects, returns]) await reset(user);
  await expect(reset(lost)).rejects.toMatchObject({ code: 'resetWaiting' });
  await finishResets();
  expect(await access(lost)).toEqual({ enrolled: true, sessions: 1 });

  const [warning] = await mailTo(objects.email, 'authenticator-reset');
  const token = new URL(warning.url).hash.slice(1);
  await expect(cancelReset({ token: '0'.repeat(64) })).rejects.toMatchObject({ code: 'resetClosed' });
  await cancelReset({ token });
  await expect(cancelReset({ token })).rejects.toMatchObject({ code: 'resetClosed' });
  await identity((tx) =>
    tx.query(
      `update authenticator_resets set created_at=now()-interval '25 hours',run_at=now()-interval '1 hour' where done_at is null`,
    ),
  );
  await identity((tx) =>
    tx.query(`update session set "createdAt"=now()-interval '2 days' where "userId"=$1`, [lost.id]),
  );
  await finishResets();
  expect(await access(lost)).toEqual({ enrolled: false, sessions: 0 });
  for (const user of [objects, returns]) expect(await access(user)).toEqual({ enrolled: true, sessions: 1 });
  expect(
    (await waitingResets()).filter(({ email }) =>
      [lost, objects, returns].some((user) => user.email === email),
    ),
  ).toEqual([]);
});

test('S1.01 · while registration is closed an operator approves one new owner for one business', async () => {
  await mailbox();
  const staff = await operator('Approving operator');
  const [owner, stranger] = await Promise.all(['Approved owner', 'Unapproved owner'].map(person));
  await actConsole(staff, { action: 'approve-owner', email: owner.email });
  expect(await mailTo(owner.email, 'owner-approved')).toHaveLength(1);
  expect((await readConsole(staff.id)).owners.map(({ email }) => email)).toContain(owner.email);
  expect((await readWorkspace(owner.id, '', { verifiedEmail: owner.email })).rights).toMatchObject({
    operator: false,
    mayOwn: true,
  });
  const mode = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: 'production' });
  try {
    await expect(create({ ...stranger, emailVerified: true } as User, 'Uninvited')).rejects.toMatchObject({
      code: 'signupClosed',
    });
    await expect(create(owner, 'Unproved address')).rejects.toMatchObject({ code: 'signupClosed' });
    await create({ ...owner, emailVerified: true } as User, 'Approved business');
  } finally {
    Object.assign(process.env, { NODE_ENV: mode });
  }
  expect((await readConsole(staff.id)).owners.map(({ email }) => email)).not.toContain(owner.email);
});
