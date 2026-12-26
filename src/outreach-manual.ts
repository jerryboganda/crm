import { z } from 'zod';
import {
  audit,
  inTurn,
  type Membership,
  membership,
  requireConversation,
  requireOwnChat,
  worksInbox,
} from './access.ts';
import { followupInstant } from './calendar.mjs';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import { decide, type Plan } from './outreach-policy.ts';
import { holdOutreach, resumeOutreach, stopAgreed, stopOutreach } from './outreach-stop.ts';
import { fieldsFor, fieldsIn } from './outreach-text.ts';
import { followDates } from './reminder-rules.ts';
import { freeUp } from './routing.ts';
import { asksToStop, refuses } from './stop-words.ts';
import { fillTemplate, readyTemplates, suits } from './templates.ts';
import { byMachine } from './trail.ts';
import { seen } from './views.ts';

const written = z.string().trim().min(1).max(1000);
const planned = z.object({
  conversation: uuid,
  opportunity: uuid.nullable().optional(),
  /** A checkout link already sent in this chat, for a reminder about paying it. */
  ref: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .optional(),
  due: z.union([
    z.iso.datetime(),
    z.iso.datetime({ local: true, precision: -1 }),
    z.enum(['later-today', 'tomorrow']),
  ]),
  text: written.optional(),
  template: z.object({ id: uuid, values: z.record(z.string().max(64), written.max(200)) }).optional(),
});
const oneMessage = ({ text, template }: z.infer<typeof planned>) => !text !== !template;

/** One time that the customer said yes to, on the clock of the customer. */
const agreed = planned.extend({
  due: z.iso.datetime({ local: true, precision: -1 }),
  /** The clock that the person who planned it saw. */
  timeZone: z.string().max(64),
  purpose: z.string().trim().min(1).max(200),
  /** The message in which the customer agreed. */
  message: uuid,
});

export const previewMessage = z.union([
  planned.extend({ action: z.literal('preview-message') }).refine(oneMessage),
  agreed.extend({ action: z.literal('preview-agreed') }).refine(oneMessage),
]);
export const outreachActions = [
  planned.extend({ action: z.literal('plan-message'), request: uuid }).refine(oneMessage),
  agreed
    .extend({
      action: z.literal('agree-followup'),
      request: uuid,
      /** The one the preview said this takes the place of. */
      replaces: uuid.nullable(),
    })
    .refine(oneMessage),
  z.object({ action: z.literal('cancel-message'), id: uuid }),
  z.object({ action: z.literal('resolve'), conversation: uuid }),
  z.object({ action: z.literal('reopen'), conversation: uuid }),
  z.object({ action: z.literal('hold'), conversation: uuid, on: z.boolean() }),
] as const;
type OutreachAction = z.infer<(typeof outreachActions)[number]>;

/** Turns what someone wants to send later into a plan, or says what is missing. */
async function prepare(
  tx: Transaction,
  member: Membership,
  actor: string,
  asked: z.infer<typeof planned>,
  agreement?: { message: string; zone: string },
) {
  if (!agreement) await requireOwnChat(tx, asked.conversation, actor);
  let due: Date;
  try {
    due = new Date(followupInstant(asked.due, agreement?.zone ?? member.time_zone));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ClientError(400, 'invalidTime');
  }
  if (due.getTime() <= Date.now()) throw new ClientError(400, 'past');
  const { rows } = await tx.query<{
    anchor: string;
    channel_id: string | null;
    deal: string | null;
    offers: boolean;
  }>(
    `select coalesce((select max(m.arrival) from messages m where m.conversation_id=c.id or ($4::boolean and m.conversation_id in (
         select a.id from conversations a where a.contact_id=c.contact_id))),0)::text anchor,c.channel_id,d.id deal,
       exists (select 1 from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
         where q.opportunity_id=d.id and ($3::text is null or (o.ref=$3 and o.status='awaiting' and o.sent_at is not null))) offers
     from conversations c left join opportunities d on d.conversation_id=c.id and d.id=coalesce($2::uuid,(
       select q.opportunity_id from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) where o.ref=$3))
     where c.id=$1`,
    [asked.conversation, asked.opportunity ?? null, asked.ref ?? null, !!agreement],
  );
  const [{ anchor, channel_id, deal, offers }] = rows;
  if ((asked.opportunity && !deal) || (asked.ref && !offers)) throw new ClientError(404, 'missing');
  const plan: Plan = {
    id: null,
    workflow: agreement ? 'agreed' : 'manual',
    agreed_message_id: agreement?.message ?? null,
    conversation_id: asked.conversation,
    opportunity_id: deal,
    ref: asked.ref ?? null,
    anchor,
    text: asked.text ?? null,
    template: null,
    first_due_at: due,
  };
  if (asked.text) {
    const used = fieldsIn(asked.text);
    if (used.some((field) => !fieldsFor.manual.includes(field as never)))
      throw new ClientError(400, 'unknownField');
    if (
      (used.includes('link') && !asked.ref) ||
      (!offers && (used.includes('offer') || used.includes('amount')))
    )
      throw new ClientError(409, 'fieldUnavailable');
  } else {
    const template = channel_id
      ? (await readyTemplates(tx, channel_id)).find(({ id }) => id === asked.template!.id)
      : undefined;
    if (!template) throw new ClientError(409, 'templateUnavailable');
    if (!suits('manual', template)) throw new ClientError(409, 'why_wrongTemplate');
    const values = Object.fromEntries(template.fields.map((field) => [field, asked.template!.values[field]]));
    if (Object.values(values).some((value) => !value)) throw new ClientError(400, 'fieldMissing');
    const { name, language, category } = template;
    plan.text = fillTemplate(template, values);
    plan.template = { name, language, category, values };
  }
  return { plan, due, verdict: await decide(tx, plan, due) };
}

/** Plans the one message that a customer agreed to, in the place of an older one and of everything automatic. */
async function recordAgreement(
  tx: Transaction,
  workspace: string,
  /** Null when the agent settled it with the customer. */
  actor: string | null,
  given: { plan: Plan; due: Date; id: string; purpose: string; zone: string; replaces: string | null },
) {
  const { plan, due, id, purpose, zone, replaces } = given;
  await stopAgreed(tx, plan.conversation_id, 'replaced', actor);
  await tx.query(
    `insert into outreach (workspace_id,id,workflow,conversation_id,opportunity_id,ref,anchor,send_key,text,template,
       due_at,first_due_at,created_by,purpose,agreed_message_id,time_zone)
     values ($1,$2,'agreed',$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,$14)`,
    [
      workspace,
      id,
      plan.conversation_id,
      plan.opportunity_id,
      plan.ref,
      plan.anchor,
      `agreed:${id}`,
      plan.text,
      plan.template,
      due.toISOString(),
      actor,
      purpose,
      plan.agreed_message_id,
      zone,
    ],
  );
  const { rows } = await tx.query<{ contact_id: string }>(
    'select contact_id from conversations where id=$1',
    [plan.conversation_id],
  );
  await stopOutreach(tx, { contact: rows[0].contact_id }, 'agreed', { automaticOnly: true });
  const wait = Math.ceil((due.getTime() - Date.now()) / 1000);
  await enqueue(tx, workspace, 'outreach.send', id, Math.max(1, wait));
  await audit(tx, workspace, actor ?? 'system', 'outreach.agreed', id, {
    after: { due: due.toISOString(), message: plan.agreed_message_id!, replaces },
  });
}

/** An agreed time belongs to the customer, whichever chat it was settled in. */
const holdCustomer = (tx: Transaction, conversation: string) =>
  tx.query(
    'select pg_advisory_xact_lock(hashtextextended(contact_id::text,260001)) from conversations where id=$1',
    [conversation],
  );

/**
 * Keeps the time that a customer said yes to when the agent repeated it. It returns null where the customer may not be
 * written to, and then a person has to see to it.
 */
export async function agreeForAgent(
  tx: Transaction,
  workspace: string,
  asked: { conversation: string; message: string; due: string; zone: string; purpose: string; text: string },
) {
  const { conversation, message, zone, purpose, text } = asked;
  const due = new Date(asked.due);
  await holdCustomer(tx, conversation);
  const { rows } = await tx.query<{ contact: string; anchor: string; open: string | null }>(
    `select c.contact_id contact,
       (select coalesce(max(m.arrival),0) from messages m where m.conversation_id in (
         select a.id from conversations a where a.contact_id=c.contact_id))::text anchor,
       (select o.id from outreach o where o.workflow='agreed' and o.state='scheduled' and o.conversation_id in (
         select a.id from conversations a where a.contact_id=c.contact_id) limit 1) open
     from conversations c where c.id=$1`,
    [conversation],
  );
  const [{ contact, anchor, open }] = rows;
  // Where the customer lives is known now, unless somebody stated it before.
  const { rows: placed } = await tx.query(
    'update contacts set time_zone=$2,updated_at=clock_timestamp() where id=$1 and time_zone is null returning id',
    [contact, zone],
  );
  if (placed.length) await followDates(tx, workspace, [contact]);
  const plan: Plan = {
    ...{ id: null, workflow: 'agreed', agreed_message_id: message, conversation_id: conversation },
    ...{ opportunity_id: null, ref: null, anchor, text, template: null, first_due_at: due },
  };
  if ((await decide(tx, plan, due)).do === 'stop') return null;
  const id = crypto.randomUUID();
  await recordAgreement(tx, workspace, null, { plan, due, id, purpose, zone, replaces: open });
  return id;
}

type Agreement = z.infer<typeof agreed>;

/** Checks that the customer really said yes, and reads the clock they live by. Holds the chat, then the customer. */
async function agreementOf(tx: Transaction, actor: string, asked: Agreement) {
  await requireOwnChat(tx, asked.conversation, actor);
  await tx.query('select 1 from conversations where id=$1 for no key update', [asked.conversation]);
  await holdCustomer(tx, asked.conversation);
  const { rows } = await tx.query<{ zone: string; own: boolean }>(
    `select coalesce(p.time_zone,w.time_zone) "zone",p.time_zone is not null own from conversations c
       join contacts p on p.id=c.contact_id join workspaces w on w.id=c.workspace_id where c.id=$1`,
    [asked.conversation],
  );
  if (rows[0].zone !== asked.timeZone) throw new ClientError(409, 'zoneChanged');
  const { rows: said } = await tx.query<{ id: string; text: string }>(
    `select m.id,m.text from messages m where m.conversation_id=$1 and m.direction='incoming' and not ${byMachine('m')}
       and m.arrival>=(select a.arrival from messages a where a.id=$2 and a.conversation_id=$1) order by m.arrival`,
    [asked.conversation, asked.message],
  );
  if (said[0]?.id !== asked.message) throw new ClientError(404, 'missing');
  if (said.some(({ text }) => asksToStop(text) || refuses(text))) throw new ClientError(409, 'notAgreed');
  const { rows: open } = await tx.query<OpenAgreement>(
    `select o.id,o.purpose,o.due_at,o.time_zone,(select s.name from memberships s
         where (s.workspace_id,s.user_id)=(o.workspace_id,o.created_by)) "by" from outreach o
       where o.workflow='agreed' and o.state='scheduled' and o.conversation_id in (select a.id from conversations a
         join conversations c on c.contact_id=a.contact_id where c.id=$1) order by o.created_at desc,o.id desc limit 1`,
    [asked.conversation],
  );
  return { ...rows[0], message: asked.message, said: said[0].text, open: open[0] ?? null };
}
export type OpenAgreement = {
  id: string;
  purpose: string;
  due_at: Date;
  time_zone: string;
  by: string | null;
};

/** Shows exactly what would go out and when, without planning it. */
export function previewManual(actor: string, workspace: string, asked: z.infer<typeof previewMessage>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const agreement = asked.action === 'preview-agreed' ? await agreementOf(tx, actor, asked) : undefined;
      // What the customer said comes back with the preview.
      if (agreement) await seen(tx, workspace, actor, 'conversation', asked.conversation);
      const { due, verdict } = await prepare(tx, member, actor, asked, agreement);
      return {
        agreed: agreement && {
          purpose: (asked as Agreement).purpose,
          said: agreement.said,
          zone: agreement.zone,
          /** False when nobody has said where the customer lives, so the clock of the business counts. */
          ownZone: agreement.own,
          replaces: agreement.open && { ...agreement.open, due_at: agreement.open.due_at.toISOString() },
        },
        at: due.toISOString(),
        do: verdict.do,
        text: verdict.do === 'send' ? verdict.text : null,
        reason: 'reason' in verdict ? verdict.reason : null,
        until: verdict.do === 'wait' ? verdict.until.toISOString() : null,
      };
    },
    'outreach.preview',
  );
}
export type ManualPreview = Awaited<ReturnType<typeof previewManual>>;

/** Asks how it went, once for each time a chat that staff answered is closed. */
async function planSurvey(tx: Transaction, workspace: string, conversation: string, actor: string) {
  const { rows } = await tx.query<{ id: string; wait: number }>(
    `insert into outreach (workspace_id,workflow,conversation_id,anchor,send_key,due_at,first_due_at,created_by)
     select $1,'survey',c.id,c.resolved_arrival,'survey:'||c.id||':'||c.resolved_arrival,f.due,f.due,coalesce(c.assignee,$3)
     from conversations c join outreach_workflows w on w.kind='survey' and w.enabled_at is not null
       and (cardinality(w.channels)=0 or c.channel_id=any(w.channels))
       cross join lateral (select now()+make_interval(mins=>w.delay_minutes) due) f
     where c.id=$2 and c.first_reply_at is not null and not c.imported
     on conflict (workspace_id,send_key) do update set state='scheduled',reason=null,settled_at=null,settled_by=null,
       due_at=excluded.due_at,first_due_at=excluded.first_due_at where outreach.state='stopped' and outreach.reason='reopened'
     returning id,greatest(0,ceil(extract(epoch from due_at-now())))::int wait`,
    [workspace, conversation, actor],
  );
  for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
}

export async function actOutreach(
  tx: Transaction,
  member: Membership,
  actor: string,
  action: OutreachAction,
): Promise<{ id: string }> {
  const { id: workspace } = member;
  switch (action.action) {
    case 'plan-message': {
      await inTurn(tx, action.request);
      const earlier = await tx.query<{ same: boolean }>(
        'select conversation_id=$2 and created_by=$3 same from outreach where send_key=$1',
        [`manual:${action.request}`, action.conversation, actor],
      );
      if (earlier.rows[0]?.same) return { id: action.request };
      if (earlier.rows[0]) throw new ClientError(409, 'changed');
      const { plan, due, verdict } = await prepare(tx, member, actor, action);
      if (verdict.do === 'stop') throw new ClientError(409, `why_${verdict.reason}`);
      await tx.query(
        `insert into outreach (workspace_id,id,workflow,conversation_id,opportunity_id,ref,anchor,send_key,text,template,
           due_at,first_due_at,created_by) values ($1,$2,'manual',$3,$4,$5,$6,$7,$8,$9,$10,$10,$11)`,
        [
          workspace,
          action.request,
          plan.conversation_id,
          plan.opportunity_id,
          plan.ref,
          plan.anchor,
          `manual:${action.request}`,
          plan.text,
          plan.template,
          due.toISOString(),
          actor,
        ],
      );
      const wait = Math.ceil((due.getTime() - Date.now()) / 1000);
      await enqueue(tx, workspace, 'outreach.send', action.request, Math.max(1, wait));
      await audit(tx, workspace, actor, 'outreach.planned', action.request);
      return { id: action.request };
    }
    case 'agree-followup': {
      await inTurn(tx, action.request);
      const earlier = await tx.query<{ same: boolean }>(
        'select conversation_id=$2 and created_by=$3 same from outreach where send_key=$1',
        [`agreed:${action.request}`, action.conversation, actor],
      );
      if (earlier.rows[0]?.same) return { id: action.request };
      if (earlier.rows[0]) throw new ClientError(409, 'changed');
      const agreement = await agreementOf(tx, actor, action);
      // Nobody replaces what a colleague agreed without having seen it.
      if ((agreement.open?.id ?? null) !== action.replaces) throw new ClientError(409, 'agreedExists');
      const { plan, due, verdict } = await prepare(tx, member, actor, action, agreement);
      if (verdict.do === 'stop') throw new ClientError(409, `why_${verdict.reason}`);
      await recordAgreement(tx, workspace, actor, {
        ...{ plan, due, id: action.request, purpose: action.purpose, zone: agreement.zone },
        replaces: action.replaces,
      });
      return { id: action.request };
    }
    case 'cancel-message': {
      const { rows } = await tx.query<{ conversation_id: string }>(
        'select conversation_id from outreach where id=$1',
        [action.id],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      await requireConversation(tx, rows[0].conversation_id);
      if (!(await stopOutreach(tx, { id: action.id }, 'cancelled', { by: actor })))
        throw new ClientError(409, 'alreadySettled');
      await audit(tx, workspace, actor, 'outreach.cancelled', action.id);
      return { id: action.id };
    }
    case 'resolve': {
      const { conversation } = action;
      await requireConversation(tx, conversation);
      const { rows } = await tx.query(
        `update conversations c set resolved_at=now(),resolved_by=$2,waiting_since=null,
           resolved_arrival=coalesce((select max(arrival) from messages m where m.conversation_id=c.id),0)
         where id=$1 and resolved_at is null returning id`,
        [conversation, actor],
      );
      if (!rows.length) return { id: conversation };
      await tx.query('delete from inbox_escalations where conversation_id=$1', [conversation]);
      await tx.query(
        "update notifications set read_at=now() where conversation_id=$1 and read_at is null and kind in ('unassigned','assigned','handover')",
        [conversation],
      );
      await stopOutreach(tx, { conversation }, 'resolved', { by: actor });
      await planSurvey(tx, workspace, conversation, actor);
      await freeUp(tx, workspace);
      await audit(tx, workspace, actor, 'conversation.resolved', conversation);
      return { id: conversation };
    }
    case 'reopen': {
      const { conversation } = action;
      await requireConversation(tx, conversation);
      const { rows } = await tx.query(
        `update conversations set resolved_at=null,resolved_by=null,resolved_arrival=null,
           waiting_since=waiting_from(workspace_id,id,null) where id=$1 and resolved_at is not null returning id`,
        [conversation],
      );
      if (!rows.length) return { id: conversation };
      await tx.query(
        `insert into inbox_escalations (workspace_id,conversation_id,waiting_since,due_at)
         select workspace_id,id,since,now() from conversations c cross join unanswered_from(c.workspace_id,c.id,null) since
         where id=$1 and since is not null on conflict do nothing`,
        [conversation],
      );
      await stopOutreach(tx, { conversation }, 'reopened', { by: actor });
      await resumeOutreach(tx, workspace, { conversation }, 'resolved', actor);
      await audit(tx, workspace, actor, 'conversation.reopened', conversation);
      return { id: conversation };
    }
    case 'hold': {
      const { conversation, on } = action;
      await requireConversation(tx, conversation);
      if (on) await holdOutreach(tx, conversation, actor);
      else {
        await tx.query('update conversations set outreach_held_at=null,outreach_held_by=null where id=$1', [
          conversation,
        ]);
        await resumeOutreach(tx, workspace, { conversation }, 'held');
      }
      await audit(tx, workspace, actor, on ? 'outreach.held' : 'outreach.released', conversation);
      return { id: conversation };
    }
  }
}
