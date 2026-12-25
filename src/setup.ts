import { z } from 'zod';
import { audit, type Membership } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

export const setupSteps = ['catalogue', 'pipeline', 'channel', 'team', 'reply'] as const;
export type SetupStep = (typeof setupSteps)[number];
export const pipelines = ['general', 'education', 'retail'] as const;
export const setupActions = [
  z.object({ action: z.literal('pipeline'), pipeline: z.enum(pipelines) }),
  z.object({ action: z.literal('test-channel') }),
  z.object({ action: z.literal('skip-setup'), step: z.enum(setupSteps), skip: z.boolean() }),
  z.object({ action: z.literal('finish-setup') }),
] as const;
type SetupAction = z.infer<(typeof setupActions)[number]>;

const demoChannel = 'Demo inbox';

/** Access is given at once, while a parcel takes days. Minutes before someone is told that it is late. */
export const usualWait = (access: boolean) => (access ? 60 : 2880);

/** Progress is read from the records themselves, so setup resumes wherever it stopped and never claims a step early. */
export async function readSetup(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<
    Record<SetupStep, boolean> & {
      skipped: SetupStep[];
      finished: boolean;
      pipelineChosen: Pipeline | null;
      testConversation: string | null;
    }
  >(
    `select exists(select 1 from products where active) catalogue, w.pipeline is not null pipeline,
      w.pipeline "pipelineChosen", exists(select 1 from conversations) channel,
      exists(select 1 from memberships where workspace_id=$1 and (role<>'owner' or deputy) and revoked_at is null)
        or exists(select 1 from invitations where revoked_at is null) team,
      exists(select 1 from messages where direction='outgoing') reply,
      w.setup_skipped skipped, w.setup_finished_at is not null finished,
      (select id from conversations where channel=$2 order by created_at,id limit 1) "testConversation"
     from workspaces w where w.id=$1`,
    [workspace, demoChannel],
  );
  return rows[0];
}
export type Pipeline = (typeof pipelines)[number];
export type Setup = Awaited<ReturnType<typeof readSetup>>;

const enquiry = {
  en: { name: 'Test customer', text: 'Hello, this is a test enquiry. What do you offer and how much is it?' },
  ar: { name: 'عميل تجريبي', text: 'مرحبًا، هذه رسالة تجريبية. ماذا تقدمون وما السعر؟' },
};

export async function actSetup(
  tx: Transaction,
  { id: workspace, role, locale }: Membership,
  actor: string,
  action: SetupAction,
) {
  if (role !== 'owner') throw new ClientError(403, 'denied');
  // Two clicks or two tabs must not add two test customers.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 660211))', [workspace]);
  if (action.action === 'pipeline') {
    // A limit the owner has already changed is theirs to keep.
    await tx.query(
      `update workspaces set pipeline=$2,completion_stage=$3,
         fulfil_minutes=case when fulfil_minutes=$4 then $5 else fulfil_minutes end where id=$1`,
      [
        workspace,
        action.pipeline,
        action.pipeline === 'education' ? 'Active' : 'Fulfilled',
        usualWait(action.pipeline !== 'education'),
        usualWait(action.pipeline === 'education'),
      ],
    );
  } else if (action.action === 'skip-setup') {
    await tx.query(
      `update workspaces set setup_skipped=case when $3::boolean then array_append(array_remove(setup_skipped,$2),$2)
        else array_remove(setup_skipped,$2) end where id=$1`,
      [workspace, action.step, action.skip],
    );
  } else if (action.action === 'finish-setup') {
    const setup = await readSetup(tx, workspace);
    if (setupSteps.some((step) => !setup[step] && !setup.skipped.includes(step)))
      throw new ClientError(409, 'setupOpen');
    await tx.query('update workspaces set setup_finished_at=coalesce(setup_finished_at,now()) where id=$1', [
      workspace,
    ]);
  } else {
    const { testConversation } = await readSetup(tx, workspace);
    if (testConversation) return { id: testConversation };
    const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
    const { name, text } = enquiry[locale];
    await tx.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
      workspace,
      contact,
      name,
    ]);
    await tx.query(
      'insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,$4,$5)',
      [workspace, conversation, contact, demoChannel, actor],
    );
    await tx.query(
      "insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,$2,$3,'incoming',$4)",
      [workspace, crypto.randomUUID(), conversation, text],
    );
    await audit(tx, workspace, actor, 'setup.test-channel', conversation);
    return { id: conversation };
  }
  await audit(tx, workspace, actor, `setup.${action.action}`, workspace);
  return { id: workspace };
}
