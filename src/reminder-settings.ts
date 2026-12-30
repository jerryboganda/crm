import { z } from 'zod';
import { audit, inScope, leadsAll, requireLead } from './access.ts';
import type { ChannelKind } from './channels.ts';
import { type CustomField, fieldsInUse } from './custom-fields.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { decide, type Workflow } from './outreach-policy.ts';
import { connectedTemplates, requireChannels, type Sample, templateChoice } from './outreach-settings.ts';
import { fieldsIn, type Language, reminderFields, reminderTriggers } from './outreach-text.ts';
import { doneWith, dueAt, planReminders, subjects } from './reminder-rules.ts';
import { pick, ready, suits, type Template } from './templates.ts';
import { seen } from './views.ts';

const wording = z.string().trim().min(1).max(1000);
const step = z.object({
  /** A step that is there already keeps its id, so nobody gets it a second time for the same date. */
  id: uuid.optional(),
  /** Below zero is before the date. */
  days: z.number().int().min(-365).max(365),
  at: z.iso.time({ precision: -1 }),
  acts: z.enum(['send', 'task']),
  en: wording,
  ar: wording,
  templates: z.object({ en: templateChoice.optional(), ar: templateChoice.optional() }),
});
const draft = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(60),
  trigger: z.enum(reminderTriggers),
  field: uuid.nullable(),
  untilPaid: z.boolean(),
  /** None chosen means every channel. */
  channels: uuid.array().max(50),
  steps: step.array().min(1).max(10),
});
type Draft = z.infer<typeof draft>;
const fits = ({ trigger, field, steps }: Draft) => {
  const allowed: readonly string[] = reminderFields[trigger];
  return (
    (trigger === 'date') === !!field &&
    steps.every(
      ({ days, en, ar, templates }) =>
        (trigger !== 'unpaid' || days >= 0) &&
        [
          ...fieldsIn(en),
          ...fieldsIn(ar),
          ...Object.values(templates).flatMap((one) => Object.values(one?.values ?? {})),
        ].every((name) => allowed.includes(name)),
    )
  );
};

export const reminderAction = z.discriminatedUnion('action', [
  draft.extend({ action: z.literal('save'), on: z.boolean() }).refine(fits, 'unknownField'),
  draft.extend({ action: z.literal('preview') }).refine(fits, 'unknownField'),
  z.object({ action: z.literal('switch'), id: uuid, on: z.boolean() }),
  z.object({ action: z.literal('remove'), id: uuid }),
]);
type ReminderAction = z.infer<typeof reminderAction>;

export type StepView = z.infer<typeof step> & { id: string };
export type RuleView = Omit<Draft, 'id' | 'steps'> & {
  id: string;
  on: boolean;
  steps: StepView[];
  /** Planned for the next weeks, and what became of the others in the last 30 days. */
  waiting: number;
  sent: number;
  tasks: number;
  stopped: number;
};
export type ReminderSettings = {
  rules: RuleView[];
  /** The dates this business keeps about its customers. */
  fields: Pick<CustomField, 'id' | 'en' | 'ar'>[];
  channels: { id: string; kind: ChannelKind; name: string | null }[];
  templates: Template[];
  timeZone: string;
  mayEdit: boolean;
};
const ruleLimit = 20;

async function settingsOf(tx: Transaction, timeZone: string, mayEdit: boolean): Promise<ReminderSettings> {
  const { rows: rules } = await tx.query<RuleView>(
    `select r.id,r.name,r.trigger,r.field_id field,r.until_paid "untilPaid",r.channels,r.enabled_at is not null "on",
       (select json_agg(json_build_object('id',s.id,'days',s.days,'at',to_char(s.at,'HH24:MI'),'acts',s.acts,'en',s.text_en,'ar',s.text_ar,
         'templates',s.templates) order by s.days,s.at,s.id) from reminder_steps s where s.rule_id=r.id and s.removed_at is null) steps,
       t.waiting,t.sent,t.tasks,t.stopped
     from reminder_rules r cross join lateral (select count(*) filter (where o.state='scheduled')::int waiting,
         count(*) filter (where o.state='sent')::int sent,count(*) filter (where o.state='task')::int tasks,
         count(*) filter (where o.state='stopped')::int stopped
       from reminder_steps s join outreach o on o.step_id=s.id join conversations c on c.id=o.conversation_id
       where s.rule_id=r.id and (o.state='scheduled' or o.settled_at>now()-interval '30 days') and ${inScope('c')}) t
     where r.removed_at is null order by r.created_at,r.id`,
  );
  const { rows: channels } = await tx.query<ReminderSettings['channels'][number]>(
    'select id,kind,name from channels where archived_at is null order by kind,name,id',
  );
  return {
    rules,
    fields: (await fieldsInUse(tx))
      .filter(({ type }) => type === 'date')
      .map(({ id, en, ar }) => ({ id, en, ar })),
    channels,
    templates: await connectedTemplates(tx),
    timeZone,
    mayEdit,
  };
}

async function requireField(tx: Transaction, { field }: Draft) {
  if (field && !(await fieldsInUse(tx)).some(({ id, type }) => id === field && type === 'date'))
    throw new ClientError(409, 'reminderField');
}

/** A reminder may not be switched on with a template that would never be sent. */
async function requireSuitable(tx: Transaction, { channels, steps }: Draft) {
  const known = (await connectedTemplates(tx)).filter(
    (one) => ready(one) && (!channels.length || channels.includes(one.channel_id)),
  );
  for (const { acts, templates } of steps)
    for (const language of ['en', 'ar'] as const) {
      const found = pick('rule', known, templates[language]?.name ?? '', language);
      if (acts === 'send' && found && !suits('rule', found)) throw new ClientError(409, 'why_wrongTemplate');
    }
}

/** Takes away what one rule planned. `planReminders` puts back what still stands. */
const clearPlans = (tx: Transaction, rule: string, by: string) =>
  tx.query(
    `update outreach set state='stopped',reason='turnedOff',settled_at=now(),settled_by=$2 where state='scheduled' and workflow='rule'
       and step_id in (select id from reminder_steps where rule_id=$1)`,
    [rule, by],
  );

export async function save(
  tx: Transaction,
  workspace: string,
  actor: string,
  asked: Extract<ReminderAction, { action: 'save' }>,
) {
  await requireChannels(tx, asked.channels);
  await requireField(tx, asked);
  if (asked.on) await requireSuitable(tx, asked);
  const values = [asked.name, asked.trigger, asked.field, asked.untilPaid, asked.channels, asked.on, actor];
  let id = asked.id;
  let was: { trigger: string; field_id: string | null; on: boolean } | undefined;
  if (id) {
    was = (
      await tx.query<NonNullable<typeof was>>(
        `select trigger,field_id,enabled_at is not null "on" from reminder_rules where id=$1 and removed_at is null for update`,
        [id],
      )
    ).rows[0];
    if (!was) throw new ClientError(404, 'missing');
    if (was.trigger !== asked.trigger) throw new ClientError(409, 'changed');
    await tx.query(
      `update reminder_rules set name=$2,field_id=$3,until_paid=$4,channels=$5,
         enabled_at=case when $6::boolean then coalesce(enabled_at,now()) end,updated_by=$7,updated_at=now() where id=$1`,
      [id, asked.name, asked.field, asked.untilPaid, asked.channels, asked.on, actor],
    );
  } else {
    // Held, so that two people who press at once do not both get the last place.
    await tx.query('select 1 from workspaces where id=$1 for no key update', [workspace]);
    const { rows } = await tx.query<{ total: number }>(
      'select count(*)::int total from reminder_rules where removed_at is null',
    );
    if (rows[0].total >= ruleLimit) throw new ClientError(409, 'reminderLimit');
    id = (
      await tx.query<{ id: string }>(
        `insert into reminder_rules (workspace_id,name,trigger,field_id,until_paid,channels,enabled_at,updated_by)
         values ($8,$1,$2,$3,$4,$5,case when $6::boolean then now() end,$7) returning id`,
        [...values, workspace],
      )
    ).rows[0].id;
  }
  await clearPlans(tx, id, actor);
  // Another date makes every step a new one. What was sent about the old date says nothing about this one.
  const kept = was && was.field_id === asked.field ? asked.steps.flatMap((one) => one.id ?? []) : [];
  await tx.query(
    'update reminder_steps set removed_at=now() where rule_id=$1 and removed_at is null and not id=any($2::uuid[])',
    [id, kept],
  );
  for (const one of asked.steps) {
    const fields = [one.days, one.at, one.acts, one.en, one.ar, one.templates];
    if (one.id && kept.includes(one.id)) {
      const { rows } = await tx.query(
        `update reminder_steps set days=$3,at=$4,acts=$5,text_en=$6,text_ar=$7,templates=$8
         where id=$1 and rule_id=$2 and removed_at is null returning 1`,
        [one.id, id, ...fields],
      );
      if (!rows.length) throw new ClientError(409, 'changed');
    } else
      await tx.query(
        `insert into reminder_steps (workspace_id,rule_id,days,at,acts,text_en,text_ar,templates)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [workspace, id, ...fields],
      );
  }
  if (asked.on) await planReminders(tx, workspace);
  const change = !was ? 'made' : was.on === asked.on ? 'changed' : asked.on ? 'on' : 'off';
  await audit(tx, workspace, actor, `outreach.rule_${change}`, id, { after: { name: asked.name } });
}

async function act(tx: Transaction, workspace: string, actor: string, asked: ReminderAction) {
  if (asked.action === 'save') return save(tx, workspace, actor, asked);
  if (asked.action === 'preview') return;
  const { rows } = await tx.query<{ on: boolean; name: string } & Draft>(
    `select enabled_at is not null "on",name,channels,field_id field,(select json_agg(json_build_object('acts',s.acts,'templates',s.templates))
       from reminder_steps s where s.rule_id=r.id and s.removed_at is null) steps
     from reminder_rules r where id=$1 and removed_at is null for update`,
    [asked.id],
  );
  const [rule] = rows;
  if (!rule) throw new ClientError(404, 'missing');
  const on = asked.action === 'switch' && asked.on;
  if (asked.action === 'switch' && on === rule.on) return;
  if (on) {
    await requireField(tx, rule);
    await requireSuitable(tx, rule);
  }
  await tx.query(
    `update reminder_rules set enabled_at=case when $2::boolean then now() end,removed_at=case when $3::boolean then now() end,
       updated_by=$4,updated_at=now() where id=$1`,
    [asked.id, on, asked.action === 'remove', actor],
  );
  await clearPlans(tx, asked.id, actor);
  if (on) await planReminders(tx, workspace);
  const change = asked.action === 'remove' ? 'removed' : on ? 'on' : 'off';
  await audit(tx, workspace, actor, `outreach.rule_${change}`, asked.id, { after: { name: rule.name } });
}

/** One reminder that would come next. `days` says which step it is. */
export type NextReminder = Sample & { contact: string; days: number; zone: string };
export type LeftOut = { reason: string; count: number; names: string[] };
export type ReminderPreview = { next: NextReminder[]; more: number; left: LeftOut[] };
const shown = 10;
const looked = 40;

/** Asks the real rules what would happen and sends nothing. The rule does not have to be saved. */
async function preview(tx: Transaction, asked: Draft, everyone: boolean): Promise<ReminderPreview> {
  await requireChannels(tx, asked.channels);
  await requireField(tx, asked);
  const rule = crypto.randomUUID();
  // A saved step keeps its name, which says who had it already. Another date field would make it a new one.
  const { rows: kept } = await tx.query<{ id: string }>(
    `select s.id from reminder_steps s join reminder_rules r on r.id=s.rule_id
     where r.id=$1 and r.field_id is not distinct from $2::uuid and s.removed_at is null`,
    [asked.id ?? null, asked.field],
  );
  const steps = asked.steps.map((one) => ({
    ...one,
    id: kept.some(({ id }) => id === one.id) ? one.id! : crypto.randomUUID(),
  }));
  const rules = `select * from jsonb_to_recordset($1::jsonb) j(id uuid,trigger text,field_id uuid,until_paid boolean,channels uuid[])`;
  const stepRows = `select * from jsonb_to_recordset($2::jsonb) j(id uuid,rule_id uuid,days int,at time)`;
  const mine = everyone
    ? 'true'
    : `exists (select 1 from conversations sc where sc.contact_id=p.id and ${inScope('sc')})`;
  const given = [
    JSON.stringify([
      {
        id: rule,
        trigger: asked.trigger,
        field_id: asked.field,
        until_paid: asked.untilPaid,
        channels: asked.channels,
      },
    ]),
    JSON.stringify(steps.map(({ id, days, at }) => ({ id, rule_id: rule, days, at }))),
  ];
  const found = `with x as materialized (${subjects(rules, mine)}),s as (${stepRows})`;
  const { rows: next } = await tx.query<{
    step: string;
    contact: string;
    name: string;
    language: Language;
    conversation: string;
    opportunity: string | null;
    ref: string | null;
    day: string;
    due: Date;
    zone: string;
    total: number;
  }>(
    `${found} select s.id step,x.contact_id contact,p.name,coalesce(c.language,case when p.language in ('en','ar') then p.language end,w.locale) "language",
       x.conversation_id conversation,x.opportunity_id opportunity,x.ref,x.day::text "day",${dueAt} due,x.zone "zone",count(*) over()::int total
     from x join s on s.rule_id=x.rule_id join contacts p on p.id=x.contact_id join conversations c on c.id=x.conversation_id
       join workspaces w on w.id=c.workspace_id
     where x.out is null and ${dueAt}>now() and ${doneWith} is null order by due,x.contact_id limit ${looked}`,
    given,
  );
  const { rows: left } = await tx.query<LeftOut>(
    `${found},said as (select x.contact_id,coalesce(x.out,case when x.conversation_id is null then 'noChat' else 'datePassed' end) reason
         from x where x.out is not null or x.conversation_id is null
           or not exists (select 1 from s where s.rule_id=x.rule_id and ${dueAt}>now())
         union select x.contact_id,${doneWith} from x join s on s.rule_id=x.rule_id
           where x.out is null and x.conversation_id is not null and ${dueAt}>now() and ${doneWith} is not null
       ${
         asked.trigger === 'unpaid'
           ? ''
           : `union select p.id,'noDate' from contacts p where p.merged_into is null and p.erased_at is null and ${mine}
           and not exists (select 1 from x where x.contact_id=p.id)
           ${asked.trigger === 'access-end' ? "and exists (select 1 from orders o join quotes q on q.id=o.quote_id join opportunities d on d.id=q.opportunity_id join conversations c on c.id=d.conversation_id where c.contact_id=p.id and o.status<>'awaiting' and o.refunded<q.amount)" : ''}`
       })
     select reason,count(*)::int count,(array_agg(p.name order by p.name,p.id))[1:3] names
     from (select distinct contact_id,reason from said) one join contacts p on p.id=one.contact_id group by reason order by count(*) desc,reason`,
    given,
  );
  const reached: NextReminder[] = [];
  const stopped = new Map<string, { contact: string; name: string }[]>();
  for (const row of next) {
    const now = steps.find(({ id }) => id === row.step)!;
    const settings: Workflow = {
      enabled_at: new Date(),
      delay_minutes: 0,
      acts: now.acts,
      channels: asked.channels,
      text_en: now.en,
      text_ar: now.ar,
      templates: now.templates,
    };
    const verdict = await decide(
      tx,
      {
        id: null,
        workflow: 'rule',
        conversation_id: row.conversation,
        opportunity_id: row.opportunity,
        ref: row.ref,
        anchor: '0',
        text: null,
        template: null,
        first_due_at: row.due,
        day: asked.trigger === 'unpaid' ? null : row.day,
      },
      row.due,
      { settings },
    );
    if (verdict.do === 'stop') {
      const known = stopped.get(verdict.reason) ?? [];
      if (!known.some(({ contact }) => contact === row.contact))
        stopped.set(verdict.reason, [...known, { contact: row.contact, name: row.name }]);
    } else
      reached.push({
        conversation: row.conversation,
        contact: row.contact,
        name: row.name,
        language: row.language,
        days: now.days,
        at: row.due.toISOString(),
        zone: row.zone,
        do: verdict.do,
        text: verdict.do === 'send' ? verdict.text : null,
        reason: 'reason' in verdict ? verdict.reason : null,
      });
  }
  const list = reached.slice(0, shown);
  const total = next[0]?.total ?? 0;
  return {
    next: list,
    more: total - (next.length - reached.length) - list.length,
    left: [
      ...[...stopped].map(([reason, people]) => ({
        reason,
        count: people.length,
        names: people.slice(0, 3).map(({ name }) => name),
      })),
      ...left,
    ],
  };
}

export function reminderSettings(actor: string, workspace: string, action?: ReminderAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<ReminderSettings | ReminderPreview> => {
      const { member, mayEdit } = await requireLead(tx, workspace, actor);
      if (action?.action === 'preview') {
        const found = await preview(tx, action, leadsAll(member));
        // Somebody who tries out a rule again and again, and finds nobody, has seen nobody.
        if (found.next.length || found.left.some(({ names }) => names.length))
          await seen(tx, workspace, actor, 'list', 'reminders');
        return found;
      }
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await act(tx, workspace, actor, action);
      }
      return settingsOf(tx, member.time_zone, mayEdit);
    },
    action ? `reminders.${action.action}` : 'reminders.view',
  );
}
