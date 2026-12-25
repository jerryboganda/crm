import { z } from 'zod';
import { audit, membership, requireConversation, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { stopOutreach } from './outreach-stop.ts';

export const consentRecord = z.object({
  purpose: z.enum(['marketing', 'sales-followup', 'ads']),
  status: z.enum(['opt-in', 'opt-out']),
  source: z.string().trim().min(1).max(200),
  verifiedAt: z.iso.datetime().optional(),
});
type RecordInput = z.infer<typeof consentRecord>;
type ConsentEvent = Pick<RecordInput, 'purpose' | 'status' | 'source'> & {
  id: string;
  verifiedAt: string;
  recordedAt: string;
  /** Null when the customer asked for it, in a message or with the link in an email. */
  recordedBy: string | null;
  byLink: boolean;
};
export type ConsentView = {
  current: Record<RecordInput['purpose'], ConsentEvent | null>;
  history: ConsentEvent[];
};

/** The latest choice for each purpose in this chat, as JSON for a query that reads conversations under this name. */
export const consentOf = (
  conversation: string,
) => `(select json_object_agg(u.purpose,(select e.status from conversation_consent_events e
    where (e.workspace_id,e.conversation_id)=(${conversation}.workspace_id,${conversation}.id) and e.purpose=u.purpose
    order by e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc limit 1))
  from unnest(array['marketing','sales-followup','ads']) u(purpose))`;

/**
 * One word about marketing for a file or a program, which has one place for it. A refusal in any chat counts before
 * every yes, as it does before each send. `chats` is a query that gives conversation ids.
 */
export const marketingIn = (chats: string) => `(select case when bool_or(l.status='opt-out') then 'opt-out'
    when count(*)>0 then 'opt-in' end from (select distinct on (e.conversation_id) e.status from conversation_consent_events e
      where e.purpose='marketing' and e.conversation_id in (${chats})
      order by e.conversation_id,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc) l)`;

/**
 * Whether purchases of this person may be reported to an advertising platform. A no in any chat counts before every
 * yes. Who asked to be left alone altogether and said nothing about this later means it here too.
 */
export async function adsChoice(tx: Transaction, contact: string) {
  const { rows } = await tx.query<{ choice: 'opt-in' | 'opt-out' | null }>(
    `select case when bool_or(purpose='ads' and status='opt-out') then 'opt-out'
         when max(verified_at) filter (where purpose='marketing' and status='opt-out')
           >=coalesce(max(verified_at) filter (where purpose='ads'),'-infinity') then 'opt-out'
         when bool_or(purpose='ads') then 'opt-in' end choice
     from (select distinct on (e.conversation_id,e.purpose) e.purpose,e.status,e.verified_at
       from conversation_consent_events e join conversations c on (c.workspace_id,c.id)=(e.workspace_id,e.conversation_id)
       where c.contact_id=$1 and e.purpose in ('ads','marketing')
       order by e.conversation_id,e.purpose,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc) latest`,
    [contact],
  );
  return rows[0].choice;
}

const fields = `e.id,e.purpose,e.status,e.source,e.verified_at as "verifiedAt",e.recorded_at as "recordedAt",m.name as "recordedBy",e.by_link as "byLink"`;
const records = `from conversation_consent_events e left join memberships m
  on (e.workspace_id,e.recorded_by)=(m.workspace_id,m.user_id) where e.workspace_id=$1 and e.conversation_id=$2`;

async function readConsent(tx: Transaction, workspace: string, conversation: string): Promise<ConsentView> {
  const fieldsAndRecords = `${fields} ${records}`;
  const { rows: latest } = await tx.query<ConsentEvent>(
    `select distinct on (e.purpose) ${fieldsAndRecords}
      order by e.purpose,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc`,
    [workspace, conversation],
  );
  const current: ConsentView['current'] = { marketing: null, 'sales-followup': null, ads: null };
  for (const event of latest) current[event.purpose] = event;
  const { rows: history } = await tx.query<ConsentEvent>(
    `select ${fieldsAndRecords} order by e.recorded_at desc,e.id desc limit 30`,
    [workspace, conversation],
  );
  return { current, history };
}

/** The person asked, so every chat with them goes quiet and not only the one they wrote in. */
async function stopContact(tx: Transaction, conversation: string, broadcasts: boolean | 'only') {
  const { rows } = await tx.query<{ contact_id: string }>(
    'select contact_id from conversations where id=$1',
    [conversation],
  );
  await stopOutreach(tx, { contact: rows[0].contact_id }, 'optedOut', { broadcasts });
}

/** Takes a customer's own request to stop as final, the moment it arrives. */
export async function recordStop(tx: Transaction, workspace: string, conversation: string, message: string) {
  await tx.query(
    `insert into conversation_consent_events (workspace_id,conversation_id,id,purpose,status,source,verified_at,message_id)
     select workspace_id,conversation_id,gen_random_uuid(),unnest(array['marketing','sales-followup']),'opt-out',
       'Customer message',least(created_at,now()),id from messages where id=$1`,
    [message],
  );
  await stopContact(tx, conversation, true);
  await audit(tx, workspace, 'system', 'consent.stopped', conversation);
}

export async function hasLeft(tx: Transaction, workspace: string, conversation: string) {
  const { current } = await readConsent(tx, workspace, conversation);
  return [current.marketing, current['sales-followup']].every((choice) => choice?.status === 'opt-out');
}

/** The customer used the link in an email. It counts like their own words in the chat. */
export async function recordLeave(tx: Transaction, workspace: string, conversation: string) {
  await tx.query(
    `insert into conversation_consent_events (workspace_id,conversation_id,id,purpose,status,source,verified_at,by_link)
     select $1,$2,gen_random_uuid(),unnest(array['marketing','sales-followup']),'opt-out','Link in an email',now(),true`,
    [workspace, conversation],
  );
  await stopContact(tx, conversation, true);
  await audit(tx, workspace, 'system', 'consent.stopped', conversation);
}

export function conversationConsent(
  actor: string,
  workspace: string,
  conversation: string,
  update?: RecordInput,
) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      await requireConversation(tx, conversation);
      if (update) {
        const result = await tx.query<{ id: string }>(
          `with stamp as (select clock_timestamp() as at)
          insert into conversation_consent_events (workspace_id,conversation_id,id,purpose,status,source,verified_at,recorded_by,recorded_at)
          select $1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,at),$8,at from stamp
          where coalesce($7::timestamptz,at)<=at returning id`,
          [
            workspace,
            conversation,
            crypto.randomUUID(),
            update.purpose,
            update.status,
            update.source,
            update.verifiedAt ?? null,
            actor,
          ],
        );
        if (!result.rows.length) throw new ClientError(400, 'invalid');
        // The choice about advertising platforms concerns no message.
        if (update.status === 'opt-out' && update.purpose !== 'ads')
          await stopContact(tx, conversation, update.purpose === 'marketing' ? 'only' : false);
        await audit(tx, workspace, actor, `consent.${update.purpose}.${update.status}`, conversation);
      }
      return readConsent(tx, workspace, conversation);
    },
    update ? 'consent.record' : 'consent.view',
  );
}
