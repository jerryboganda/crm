import { z } from 'zod';
import { audit, inScope, leadsAll, membership } from './access.ts';
import type { ChannelKind } from './channels.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { type Candidate, candidatesFor } from './outreach.ts';
import { decide, type Policy, policySchema, type Workflow } from './outreach-policy.ts';
import { resumeOutreach, stopOutreach } from './outreach-stop.ts';
import {
  fieldNames,
  fieldsFor,
  fieldsIn,
  type Language,
  type OutreachKind,
  outreachKinds,
  usual,
  type WorkflowKind,
  workflowKinds,
} from './outreach-text.ts';
import { listTemplates, pick, ready, suits, type Template } from './templates.ts';

const kind = z.enum(workflowKinds);
const wording = z.string().trim().min(1).max(1000);
const templateChoice = z.object({
  name: z.string().min(1).max(512),
  values: z.record(z.string().max(64), z.enum(fieldNames)),
});
const draft = z.object({
  kind,
  delay: z.number().int().min(0).max(43_200),
  /** A task leaves the message to a person instead of sending it. */
  acts: z.enum(['send', 'task']),
  /** None chosen means every channel. */
  channels: uuid.array().max(50),
  en: wording,
  ar: wording,
  templates: z.object({ en: templateChoice.optional(), ar: templateChoice.optional() }),
});
type Draft = z.infer<typeof draft>;
const fits = ({ kind, en, ar, templates, acts }: Draft) => {
  const allowed: readonly string[] = fieldsFor[kind];
  return (
    [
      ...fieldsIn(en),
      ...fieldsIn(ar),
      ...Object.values(templates).flatMap((one) => Object.values(one?.values ?? {})),
    ].every((field) => allowed.includes(field)) &&
    (kind !== 'survey' || acts === 'send')
  );
};

export const outreachSettingsAction = z.discriminatedUnion('action', [
  draft.extend({ action: z.literal('save-workflow'), on: z.boolean() }).refine(fits, 'unknownField'),
  draft.extend({ action: z.literal('preview-workflow') }).refine(fits, 'unknownField'),
  z.object({ action: z.literal('save-policy'), policy: policySchema }),
  z.object({
    action: z.literal('pause'),
    target: z.string().regex(/^(all|workflow:[a-z-]{1,40}|channel:[0-9a-f-]{36})$/),
    on: z.boolean(),
  }),
]);
type SettingsAction = z.infer<typeof outreachSettingsAction>;

export type WorkflowView = Draft & {
  on: boolean;
  sent: number;
  stopped: number;
  waiting: number;
};
export type OutreachSettings = {
  workflows: WorkflowView[];
  policy: Policy;
  pauses: { target: string; by: string; at: string }[];
  channels: { id: string; kind: ChannelKind; name: string | null }[];
  templates: Template[];
  /** Ratings from the last 30 days. */
  ratings: { asked: number; answered: number; good: number; low: number };
  mayEdit: boolean;
};

async function requireLead(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  // One team's manager may look, but these rules reach every team's customers.
  return { member, mayEdit: leadsAll(member) };
}

/** A number that was disconnected sends nothing, so its templates are not offered. */
async function connectedTemplates(tx: Transaction) {
  const { rows } = await tx.query<{ id: string }>('select id from channels where archived_at is null');
  return (await listTemplates(tx)).filter(({ channel_id }) => rows.some(({ id }) => id === channel_id));
}

async function settingsOf(tx: Transaction, mayEdit: boolean): Promise<OutreachSettings> {
  const { rows: saved } = await tx.query<Workflow & { kind: WorkflowKind }>(
    'select * from outreach_workflows',
  );
  const { rows: totals } = await tx.query<{
    workflow: string;
    sent: number;
    stopped: number;
    waiting: number;
  }>(
    `select workflow,count(*) filter (where state='sent')::int sent,count(*) filter (where state in ('stopped','task'))::int stopped,
       count(*) filter (where state='scheduled')::int waiting from outreach o
         join conversations c on (c.workspace_id,c.id)=(o.workspace_id,o.conversation_id)
     where (state='scheduled' or settled_at>now()-interval '30 days') and ${inScope('c')} group by workflow`,
  );
  const { rows: pauses } = await tx.query<OutreachSettings['pauses'][number]>(
    `select p.target,m.name "by",p.paused_at at from outreach_pauses p join memberships m
       on (m.workspace_id,m.user_id)=(p.workspace_id,p.paused_by) order by p.paused_at`,
  );
  const { rows: channels } = await tx.query<OutreachSettings['channels'][number]>(
    'select id,kind,name from channels where archived_at is null order by kind,name,id',
  );
  const { rows: ratings } = await tx.query<OutreachSettings['ratings']>(
    `select count(*)::int asked,count(a.score)::int answered,count(*) filter (where a.score>=4)::int good,
       count(*) filter (where a.score<=2)::int low
     from outreach o join conversations c on (c.workspace_id,c.id)=(o.workspace_id,o.conversation_id)
       left join survey_answers a on (a.workspace_id,a.outreach_id)=(o.workspace_id,o.id)
     where o.workflow='survey' and o.state='sent' and o.settled_at>now()-interval '30 days' and ${inScope('c')}`,
  );
  const { rows: policy } = await tx.query<{ outreach_policy: Policy }>(
    "select outreach_policy from workspaces where id::text=current_setting('crm.workspace',true)",
  );
  return {
    workflows: workflowKinds.map((name) => {
      const own = saved.find((row) => row.kind === name);
      const total = totals.find((row) => row.workflow === name);
      return {
        kind: name,
        on: !!own?.enabled_at,
        delay: own?.delay_minutes ?? usual[name].delay,
        acts: own?.acts ?? 'send',
        channels: own?.channels ?? [],
        en: own?.text_en ?? usual[name].en,
        ar: own?.text_ar ?? usual[name].ar,
        templates: own?.templates ?? {},
        sent: total?.sent ?? 0,
        stopped: total?.stopped ?? 0,
        waiting: total?.waiting ?? 0,
      };
    }),
    policy: policy[0].outreach_policy,
    pauses,
    channels,
    templates: await connectedTemplates(tx),
    ratings: ratings[0],
    mayEdit,
  };
}

async function requireChannels(tx: Transaction, channels: string[]) {
  const { rows } = await tx.query(
    'select id from channels where id=any($1::uuid[]) and archived_at is null',
    [channels],
  );
  if (rows.length !== new Set(channels).size) throw new ClientError(404, 'missing');
}

/** A sales follow-up may not be switched on with a template that would never be sent. */
async function requireSuitable(tx: Transaction, { kind, acts, channels, templates }: Draft) {
  if (acts === 'task') return;
  const known = (await connectedTemplates(tx)).filter(
    (one) => ready(one) && (!channels.length || channels.includes(one.channel_id)),
  );
  for (const language of ['en', 'ar'] as const) {
    const found = pick(kind, known, templates[language]?.name ?? '', language);
    if (found && !suits(kind, found)) throw new ClientError(409, 'why_wrongTemplate');
  }
}

async function save(tx: Transaction, workspace: string, actor: string, action: SettingsAction) {
  switch (action.action) {
    case 'save-workflow': {
      await requireChannels(tx, action.channels);
      if (action.on) await requireSuitable(tx, action);
      const { rows } = await tx.query<{ was: boolean }>(
        `with before as (select enabled_at is not null was from outreach_workflows where kind=$2)
         insert into outreach_workflows as w (workspace_id,kind,enabled_at,delay_minutes,acts,channels,text_en,text_ar,templates,updated_by)
         values ($1,$2,case when $3::boolean then now() end,$4,$5,$6,$7,$8,$9,$10)
         on conflict (workspace_id,kind) do update set
           enabled_at=case when $3::boolean then coalesce(w.enabled_at,now()) end,delay_minutes=excluded.delay_minutes,
           acts=excluded.acts,channels=excluded.channels,text_en=excluded.text_en,text_ar=excluded.text_ar,
           templates=excluded.templates,updated_by=excluded.updated_by,updated_at=now()
         returning coalesce((select was from before),false) was`,
        [
          workspace,
          action.kind,
          action.on,
          action.delay,
          action.acts,
          action.channels,
          action.en,
          action.ar,
          action.templates,
          actor,
        ],
      );
      if (!action.on)
        await tx.query(
          `update outreach set state='stopped',reason='turnedOff',settled_at=now(),settled_by=$2
           where workflow=$1 and state='scheduled'`,
          [action.kind, actor],
        );
      const change = action.on === rows[0].was ? 'changed' : action.on ? 'on' : 'off';
      return audit(tx, workspace, actor, `outreach.workflow_${change}`, action.kind);
    }
    case 'save-policy':
      await tx.query('update workspaces set outreach_policy=$2 where id=$1', [workspace, action.policy]);
      return audit(tx, workspace, actor, 'outreach.policy', workspace, { after: action.policy });
    case 'pause': {
      const [type, name] = [action.target.split(':')[0], action.target.slice(action.target.indexOf(':') + 1)];
      if (type === 'channel') await requireChannels(tx, [name]);
      if (type === 'workflow' && !outreachKinds.includes(name as OutreachKind))
        throw new ClientError(404, 'missing');
      if (action.on)
        await tx.query(
          'insert into outreach_pauses (workspace_id,target,paused_by) values ($1,$2,$3) on conflict do nothing',
          [workspace, action.target, actor],
        );
      else {
        await tx.query('delete from outreach_pauses where target=$1', [action.target]);
        await resumeOutreach(tx, workspace, { reason: 'paused' }, 'paused');
      }
      return audit(tx, workspace, actor, action.on ? 'outreach.paused' : 'outreach.resumed', action.target);
    }
  }
}

const sampleSize = 5;
export type Sample = {
  conversation: string;
  name: string;
  language: Language;
  at: string;
  do: 'send' | 'wait' | 'stop' | 'task';
  text: string | null;
  reason: string | null;
};

/** Runs the real rules on real chats and sends nothing. */
async function dryRun(tx: Transaction, asked: Draft) {
  await requireChannels(tx, asked.channels);
  const settings: Workflow = {
    enabled_at: new Date(),
    delay_minutes: asked.delay,
    acts: asked.acts,
    channels: asked.channels,
    text_en: asked.en,
    text_ar: asked.ar,
    templates: asked.templates,
  };
  const near = `(cardinality($1::uuid[])=0 or c.channel_id=any($1::uuid[])) and ${inScope('c')}`;
  const query =
    asked.kind === 'survey'
      ? `select c.id conversation_id,null::uuid opportunity_id,null::text ref,c.resolved_arrival::text anchor,'' send_key,c.resolved_at at
         from conversations c where c.resolved_at is not null and c.first_reply_at is not null and not c.imported and ${near}`
      : candidatesFor(asked.kind, near);
  const { rows } = await tx.query<Candidate & { name: string; language: Language; total: number }>(
    `select x.*,p.name,coalesce(c.language,w.locale) language,count(*) over()::int total from (${query}) x
       join conversations c on c.id=x.conversation_id join workspaces w on w.id=c.workspace_id
       join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
     order by x.at desc limit ${sampleSize}`,
    [asked.channels],
  );
  const samples: Sample[] = [];
  for (const row of rows) {
    const due = new Date(Math.max(Date.now(), row.at.getTime() + asked.delay * 60_000));
    const { conversation_id, opportunity_id, ref, anchor } = row;
    const verdict = await decide(
      tx,
      {
        id: null,
        workflow: asked.kind,
        conversation_id,
        opportunity_id,
        ref,
        anchor,
        text: null,
        template: null,
        first_due_at: due,
      },
      due,
      { settings },
    );
    samples.push({
      conversation: conversation_id,
      name: row.name,
      language: row.language,
      at: due.toISOString(),
      do: verdict.do,
      text: verdict.do === 'send' ? verdict.text : null,
      reason: 'reason' in verdict ? verdict.reason : null,
    });
  }
  return { samples, total: rows[0]?.total ?? 0 };
}
export type DryRun = Awaited<ReturnType<typeof dryRun>>;

export function outreachSettings(actor: string, workspace: string, action?: SettingsAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<OutreachSettings | DryRun> => {
      const { mayEdit } = await requireLead(tx, workspace, actor);
      if (action?.action === 'preview-workflow') return dryRun(tx, action);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await save(tx, workspace, actor, action);
      }
      return settingsOf(tx, mayEdit);
    },
    action ? `outreach.${action.action}` : 'outreach.view',
  );
}

export const historyFilters = z
  .object({
    view: z.literal('history'),
    when: z.enum(['planned', 'done']).default('done'),
    workflow: z.enum(outreachKinds).optional(),
    cursor: cursor.optional(),
  })
  .strict();
export type OutreachRow = {
  id: string;
  workflow: OutreachKind;
  conversation: string;
  name: string;
  channel: string;
  text: string | null;
  state: 'scheduled' | 'sent' | 'stopped' | 'task';
  reason: string | null;
  at: string;
  /** How far the message got after it left here. Null on a demo chat. */
  delivery: string | null;
  by: string | null;
  score: number | null;
};
const historyPage = 50;

/** Every automatic message, whether it went or not, and why. */
export const outreachHistory = (actor: string, workspace: string, filters: z.infer<typeof historyFilters>) =>
  scoped(
    actor,
    uuid.parse(workspace),
    async (tx) => {
      await requireLead(tx, workspace, actor);
      const planned = filters.when === 'planned';
      const [at, compare, direction] = planned ? ['o.due_at', '>', 'asc'] : ['o.settled_at', '<', 'desc'];
      const { rows } = await tx.query<OutreachRow>(
        `select o.id,o.workflow,o.conversation_id conversation,p.name,c.channel,o.text,o.state,o.reason,m.state delivery,
           (select s.name from memberships s where s.workspace_id=o.workspace_id
             and s.user_id=coalesce(o.settled_by,case when o.workflow='manual' then o.created_by end)) "by",a.score,
           to_char(${at} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at
         from outreach o join conversations c on (c.workspace_id,c.id)=(o.workspace_id,o.conversation_id)
           join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
           left join messages m on (m.workspace_id,m.id)=(o.workspace_id,o.message_id)
           left join survey_answers a on (a.workspace_id,a.outreach_id)=(o.workspace_id,o.id)
         where (o.state='scheduled')=$1::boolean and ($2::text is null or o.workflow=$2) and ${inScope('c')}
           and ($3::timestamptz is null or (${at},o.id)${compare}($3::timestamptz,$4::uuid))
         order by ${at} ${direction},o.id ${direction} limit ${historyPage + 1}`,
        [planned, filters.workflow ?? null, filters.cursor?.[0] ?? null, filters.cursor?.[1] ?? null],
      );
      const page = rows.slice(0, historyPage);
      const last = page.at(-1);
      return { rows: page, next: rows.length > historyPage && last ? encodeCursor(last.at, last.id) : null };
    },
    'outreach.history',
  );
