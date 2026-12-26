import { z } from 'zod';
import { audit, membership } from './access.ts';
import { followupInstant } from './calendar.mjs';
import { offersSwitchedOff } from './charges/tally.ts';
import type { ChannelKind } from './channels.ts';
import { checkFilters, fieldFilters, meetsFilters } from './custom-fields.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { cursor, encodeCursor, stageFilter } from './inbox.ts';
import { enqueue, type Job } from './jobs.ts';
import { hasLabel } from './labels.ts';
import { decide, type Plan, type Workflow } from './outreach-policy.ts';
import type { Sample } from './outreach-settings.ts';
import { fieldNames, fieldsFor, fieldsIn, type Language } from './outreach-text.ts';
import { findTemplate, listTemplates, suits, type Template } from './templates.ts';
import { byMachine, oneAddress } from './trail.ts';

const words = z.string().trim().min(1).max(140).array().max(20);
const days = z.number().int().min(1).max(3650).nullable();
const audience = z
  .object({
    language: z.enum(['any', 'en', 'ar']),
    /** By id, so a new name changes nobody's audience. */
    labels: uuid.array().max(20),
    interests: words,
    /** The business's own fields. A person has to fit every one of them. */
    fields: fieldFilters,
    countries: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .array()
      .max(50),
    stages: stageFilter.array().max(32),
    /** About one product when it is named, and about any purchase when it is not. */
    bought: z.enum(['any', 'yes', 'no']),
    product: uuid.nullable(),
    wroteWithin: days,
    silentFor: days,
  })
  .strict();
export type Audience = z.infer<typeof audience>;

const wording = z.string().trim().min(1).max(1000).nullable();
const templateChoice = z.object({
  name: z.string().min(1).max(512),
  values: z.record(z.string().max(64), z.enum(fieldNames)),
});
const draft = z.object({
  name: z.string().trim().min(1).max(140),
  /** None for the practice chats, which send nothing outside. */
  channel: uuid.nullable(),
  audience,
  en: wording,
  ar: wording,
  templates: z.object({ en: templateChoice.optional(), ar: templateChoice.optional() }),
  /** In the business's own time. None means as soon as an owner agrees. */
  due: z.iso.datetime({ local: true, precision: -1 }).nullable(),
  perMinute: z.number().int().min(1).max(60),
});
type Draft = z.infer<typeof draft>;
const speaksOfPeople = ({ en, ar, templates }: Draft) =>
  [
    ...fieldsIn(en ?? ''),
    ...fieldsIn(ar ?? ''),
    ...Object.values(templates).flatMap((one) => Object.values(one?.values ?? {})),
  ].every((field) => (fieldsFor.broadcast as readonly string[]).includes(field));

const revision = z.iso.datetime({ precision: 6 });
export const broadcastAction = z.discriminatedUnion('action', [
  draft
    .extend({ action: z.literal('save'), id: uuid, revision: revision.nullable() })
    .refine(speaksOfPeople, 'unknownField'),
  draft.extend({ action: z.literal('preview') }).refine(speaksOfPeople, 'unknownField'),
  z.object({ action: z.literal('test'), id: uuid, contact: uuid, request: uuid }),
  z.object({ action: z.literal('ask'), id: uuid, revision }),
  z.object({ action: z.literal('approve'), id: uuid, revision }),
  z.object({ action: z.literal('stop'), id: uuid }),
  z.object({ action: z.literal('discard'), id: uuid }),
]);
type BroadcastAction = z.infer<typeof broadcastAction>;
export const broadcastFilters = z.object({ view: z.literal('list'), cursor: cursor.optional() }).strict();

/** Which languages the message must exist in for everyone chosen to be able to read it. */
const spoken = ({ audience: { language } }: Pick<Draft, 'audience'>): Language[] =>
  language === 'any' ? ['en', 'ar'] : [language];

/**
 * Everyone who fits, one row for each person, with what stands in the way. `$1` is the channel and `$2` the audience.
 * The latest chat on the channel speaks for the person. Two records with one phone number count once, and a stop from
 * either covers both.
 */
const people = `asked as (select $2::jsonb a),
  words as (select a->>'language' language,a->>'bought' bought,(a->>'product')::uuid product,(a->>'wroteWithin')::int wrote,
      (a->>'silentFor')::int silent,a->'fields' fields,array(select jsonb_array_elements_text(a->'labels'))::uuid[] labels,
      array(select jsonb_array_elements_text(a->'interests')) interests,
      array(select jsonb_array_elements_text(a->'countries')) countries,
      array(select jsonb_array_elements_text(a->'stages')) stages from asked),
  choice as (select distinct on (e.conversation_id) e.status,c.contact_id,c.channel_id,c.person_key,c.source_person
    from conversation_consent_events e join conversations c on (c.workspace_id,c.id)=(e.workspace_id,e.conversation_id)
    where e.purpose='marketing'
    order by e.conversation_id,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc),
  latest as (select distinct on (c.contact_id) c.id,c.contact_id,c.person_key,c.source_person,p.name,coalesce(c.person_key,c.contact_id::text) person,
      coalesce(c.last_message_at,c.created_at) at,
      coalesce(c.language,case when p.language in ('en','ar') then p.language end,w.locale) language
    from words f cross join conversations c join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
      join workspaces w on w.id=c.workspace_id
    where c.channel_id is not distinct from $1::uuid and c.erased_at is null and p.erased_at is null
      and (cardinality(f.labels)=0 or ${hasLabel('p', 'f.labels')})
      and (cardinality(f.interests)=0 or p.interests && f.interests)
      and ${meetsFilters('p', 'f.fields')}
      and (cardinality(f.countries)=0 or p.country=any(f.countries))
    order by c.contact_id,coalesce(c.last_message_at,c.created_at) desc,c.id),
  matched as (select l.*,
      exists (select 1 from choice where choice.contact_id=l.contact_id and choice.status='opt-out') stopped,
      exists (select 1 from choice where choice.contact_id=l.contact_id and choice.status='opt-in'
        and choice.channel_id is not distinct from $1::uuid and ${oneAddress('choice', 'l')}) agreed
    from latest l cross join words f
      cross join lateral (select max(m.created_at) at from messages m join conversations c on c.id=m.conversation_id
        where c.contact_id=l.contact_id and m.direction='incoming' and not ${byMachine('m')}) wrote
    where (f.language='any' or l.language=f.language)
      and (cardinality(f.stages)=0 or exists (select 1 from opportunities d join conversations c on c.id=d.conversation_id
        where c.contact_id=l.contact_id and (d.stage=any(f.stages) or d.stage_id::text=any(f.stages))))
      and (f.bought='any' or (f.bought='yes')=exists (select 1 from orders o join quotes q on q.id=o.quote_id
        join opportunities d on d.id=q.opportunity_id join conversations c on c.id=d.conversation_id
        where c.contact_id=l.contact_id and o.settled_at is not null and (f.product is null
          or exists (select 1 from quote_lines n where n.quote_id=q.id and n.product_id=f.product))))
      and (f.wrote is null or wrote.at>=now()-make_interval(days=>f.wrote))
      and (f.silent is null or wrote.at<now()-make_interval(days=>f.silent))),
  ranked as (select m.*,bool_or(m.stopped) over (partition by m.person) silenced,
      row_number() over (partition by m.person order by m.agreed desc,m.at desc,m.id) place from matched m)`;
const reached = 'agreed and not silenced and place=1';

type Row = {
  id: string;
  name: string;
  channel_id: string | null;
  audience: Audience;
  text_en: string | null;
  text_ar: string | null;
  templates: Workflow['templates'];
  due_at: Date | null;
  per_minute: number;
  asked_by: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  started_at: Date | null;
  planned_at: Date | null;
  stopped_at: Date | null;
  revision: string;
};
const asWorkflow = (row: Pick<Row, 'text_en' | 'text_ar' | 'templates'>): Workflow => ({
  enabled_at: new Date(),
  delay_minutes: 0,
  acts: 'send',
  channels: [],
  text_en: row.text_en,
  text_ar: row.text_ar,
  templates: row.templates,
});
const stamp = `to_char(b.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

async function requireBroadcast(tx: Transaction, id: string, seen?: string) {
  const { rows } = await tx.query<Row>(
    `select b.*,${stamp} revision from broadcasts b where b.id=$1 for update`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new ClientError(404, 'missing', { subject: id });
  if (seen && row.revision !== seen) throw new ClientError(409, 'broadcastChanged');
  return row;
}

/** An owner agrees to words that everyone chosen can read, so missing ones are refused before anybody is asked. */
async function requireComplete(
  tx: Transaction,
  { channel, ...asked }: Pick<Draft, 'channel' | 'audience' | 'en' | 'ar' | 'templates'>,
) {
  let kind: ChannelKind | null = null;
  if (channel) {
    const { rows } = await tx.query<{ kind: ChannelKind }>(
      'select kind from channels where id=$1 and archived_at is null',
      [channel],
    );
    if (!rows[0]) throw new ClientError(404, 'missing', { subject: channel });
    kind = rows[0].kind;
  }
  for (const language of spoken(asked)) {
    if (kind !== 'whatsapp') {
      if (!asked[language]) throw new ClientError(400, 'broadcastWording');
      continue;
    }
    const choice = asked.templates[language];
    const template = choice && (await findTemplate(tx, 'broadcast', channel!, choice.name, language));
    if (!template) throw new ClientError(409, 'broadcastTemplate');
    if (!suits('broadcast', template)) throw new ClientError(409, 'why_wrongTemplate');
    if (template.fields.some((field) => !choice.values[field])) throw new ClientError(400, 'fieldMissing');
  }
}

/** Refuses a label or a field that this business does not have, and writes what is left the way the database reads it. */
async function checkAudience(tx: Transaction, asked: Audience): Promise<Audience> {
  const { rows } = await tx.query<{ id: string }>(
    'select x.id from unnest($1::uuid[]) x(id) where not exists (select 1 from labels l where l.id=x.id) limit 1',
    [asked.labels],
  );
  if (rows[0]) throw new ClientError(404, 'missing', { subject: rows[0].id });
  return { ...asked, fields: await checkFilters(tx, asked.fields) };
}

function instant(due: string | null, zone: string) {
  if (!due) return null;
  try {
    return new Date(followupInstant(due, zone));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ClientError(400, 'invalidTime');
  }
}

const planOf = (fields: Partial<Plan>, conversation: string, due: Date): Plan => ({
  id: null,
  workflow: 'broadcast',
  conversation_id: conversation,
  opportunity_id: null,
  ref: null,
  anchor: '0',
  text: null,
  template: null,
  first_due_at: due,
  ...fields,
});

export type BroadcastPreview = {
  matched: number;
  reach: number;
  optedOut: number;
  noConsent: number;
  duplicates: number;
  samples: Sample[];
};
const sampleSize = 5;

/** Counts the people and runs the real check on the first few. Nothing is saved or sent. */
async function preview(tx: Transaction, asked: Draft, zone: string): Promise<BroadcastPreview> {
  await requireComplete(tx, asked);
  const audience = await checkAudience(tx, asked.audience);
  const now = new Date();
  const due = instant(asked.due, zone) ?? now;
  const args = [asked.channel, audience];
  const { rows: totals } = await tx.query<Omit<BroadcastPreview, 'samples'>>(
    `with ${people} select count(*)::int matched,count(*) filter (where ${reached})::int reach,
       count(*) filter (where silenced)::int "optedOut",count(*) filter (where not silenced and not agreed)::int "noConsent",
       count(*) filter (where not silenced and agreed and place>1)::int duplicates from ranked`,
    args,
  );
  const { rows } = await tx.query<{ id: string; name: string; language: Language }>(
    `with ${people} select id,name,language from ranked where ${reached} order by at desc,id limit ${sampleSize}`,
    args,
  );
  const settings = asWorkflow({ text_en: asked.en, text_ar: asked.ar, templates: asked.templates });
  const samples: Sample[] = [];
  for (const { id, name, language } of rows) {
    const at = due > now ? due : now;
    const verdict = await decide(tx, planOf({}, id, at), at, { settings });
    samples.push({
      conversation: id,
      name,
      language,
      at: at.toISOString(),
      do: verdict.do,
      text: verdict.do === 'send' ? verdict.text : null,
      reason: 'reason' in verdict ? verdict.reason : null,
    });
  }
  return { ...totals[0], samples };
}

/** Sends the real message to one person now, so someone can read it on their own phone first. */
async function test(
  tx: Transaction,
  workspace: string,
  actor: string,
  { id, contact, request }: Extract<BroadcastAction, { action: 'test' }>,
) {
  const row = await requireBroadcast(tx, id);
  if (row.stopped_at) throw new ClientError(409, 'why_broadcastStopped');
  // Its first answer got lost. The test is under way, and asking again must not refuse it for being there.
  if ((await tx.query('select 1 from outreach where id=$1 and broadcast_id=$2', [request, id])).rows.length)
    return false;
  const { rows } = await tx.query<{ id: string }>(
    `select id from conversations where contact_id=$1 and channel_id is not distinct from $2::uuid and erased_at is null
     order by coalesce(last_message_at,created_at) desc,id limit 1`,
    [contact, row.channel_id],
  );
  if (!rows[0]) throw new ClientError(409, 'noChatHere');
  const now = new Date();
  const verdict = await decide(tx, planOf({ broadcast_id: id, test: true }, rows[0].id, now), now, {
    settings: asWorkflow(row),
  });
  if (verdict.do !== 'send') throw new ClientError(409, `why_${verdict.reason}`);
  await tx.query(
    `insert into outreach (workspace_id,id,workflow,broadcast_id,test,conversation_id,anchor,send_key,due_at,first_due_at,created_by)
     values ($1,$2::uuid,'broadcast',$3,true,$4,0,'broadcast-test:'||$2::uuid,now(),now(),$5) on conflict (workspace_id,send_key) do nothing`,
    [workspace, request, id, rows[0].id, actor],
  );
  await enqueue(tx, workspace, 'outreach.send', request);
  return true;
}

async function act(
  tx: Transaction,
  { id: workspace, role, time_zone }: Awaited<ReturnType<typeof membership>>,
  actor: string,
  action: Exclude<BroadcastAction, { action: 'preview' }>,
) {
  const log = (name: string) => audit(tx, workspace, actor, `broadcast.${name}`, action.id);
  switch (action.action) {
    case 'save': {
      await requireComplete(tx, action);
      const due = instant(action.due, time_zone);
      const values = [
        action.id,
        action.name,
        action.channel,
        {
          ...(await checkAudience(tx, action.audience)),
          product: action.audience.bought === 'any' ? null : action.audience.product,
        },
        action.en,
        action.ar,
        action.templates,
        due?.toISOString() ?? null,
        action.perMinute,
      ];
      // The first answer got lost on its way. What it saved is still there, so there is nothing to do or to log.
      const kept = async () =>
        (
          await tx.query<{ kept: boolean }>(
            `select ${stamp} is distinct from $10::text and b.approved_at is null and b.stopped_at is null and
               (b.name,b.channel_id,b.audience,b.text_en,b.text_ar,b.templates,b.due_at,b.per_minute)
                 is not distinct from ($2::text,$3::uuid,$4::jsonb,$5::text,$6::text,$7::jsonb,$8::timestamptz,$9::int) kept
             from broadcasts b where b.id=$1 for update`,
            [...values, action.revision],
          )
        ).rows[0]?.kept;
      if (await kept()) return;
      if (due && due.getTime() <= Date.now()) throw new ClientError(400, 'past');
      if (action.revision) {
        const row = await requireBroadcast(tx, action.id, action.revision);
        if (row.approved_at || row.stopped_at) throw new ClientError(409, 'broadcastSettled');
        // Whoever was asked would be agreeing to something else, so the question is withdrawn.
        await tx.query(
          `update broadcasts set name=$2,channel_id=$3,audience=$4,text_en=$5,text_ar=$6,templates=$7,due_at=$8,per_minute=$9,
             asked_by=null,updated_at=clock_timestamp() where id=$1`,
          values,
        );
      } else {
        const { rows } = await tx.query(
          `insert into broadcasts (id,name,channel_id,audience,text_en,text_ar,templates,due_at,per_minute,workspace_id,created_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing returning 1`,
          [...values, workspace, actor],
        );
        // Pressed twice at one moment, the second press finds the first only here.
        if (!rows.length && (await kept())) return;
        if (!rows.length) throw new ClientError(409, 'broadcastChanged');
      }
      return log('saved');
    }
    case 'test':
      return (await test(tx, workspace, actor, action)) ? log('tested') : undefined;
    case 'ask': {
      const row = await requireBroadcast(tx, action.id, action.revision);
      if (row.approved_at || row.stopped_at) throw new ClientError(409, 'broadcastSettled');
      if (row.asked_by === actor) return;
      await tx.query('update broadcasts set asked_by=$2 where id=$1', [action.id, actor]);
      return log('asked');
    }
    case 'approve': {
      if (role !== 'owner') throw new ClientError(403, 'denied');
      const row = await requireBroadcast(tx, action.id, action.revision);
      if (row.approved_by === actor && !row.stopped_at) return;
      if (row.approved_at || row.stopped_at) throw new ClientError(409, 'broadcastSettled');
      await requireComplete(tx, { ...row, channel: row.channel_id, en: row.text_en, ar: row.text_ar });
      if (row.channel_id && (await offersSwitchedOff(tx, workspace, row.channel_id)))
        throw new ClientError(409, 'why_paidOff');
      const wait = row.due_at ? Math.ceil((row.due_at.getTime() - Date.now()) / 1000) : 0;
      if (row.due_at && wait <= 0) throw new ClientError(400, 'past');
      await tx.query('update broadcasts set approved_by=$2,approved_at=now() where id=$1', [
        action.id,
        actor,
      ]);
      await enqueue(tx, workspace, 'broadcast.start', action.id, wait);
      return log('approved');
    }
    case 'stop': {
      const row = await requireBroadcast(tx, action.id);
      if (!row.approved_at || row.stopped_at) throw new ClientError(409, 'broadcastSettled');
      const { rows } = await tx.query(
        `update outreach set state='stopped',reason='broadcastStopped',settled_at=now(),settled_by=$2
         where broadcast_id=$1 and state='scheduled' returning 1`,
        [action.id, actor],
      );
      const { rows: leaving } = await tx.query(
        `select 1 from outreach o join messages m on m.id=o.message_id where o.broadcast_id=$1 and m.state='queued' limit 1`,
        [action.id],
      );
      if (row.planned_at && !rows.length && !leaving.length) throw new ClientError(409, 'broadcastSettled');
      await tx.query('update broadcasts set stopped_at=now(),stopped_by=$2 where id=$1', [action.id, actor]);
      return log('stopped');
    }
    case 'discard': {
      const row = await requireBroadcast(tx, action.id);
      if (row.approved_at || row.stopped_at) throw new ClientError(409, 'broadcastSettled');
      const { rows } = await tx.query('select 1 from outreach where broadcast_id=$1 limit 1', [action.id]);
      // A test that went out stays in its chat, and so does the record of where it came from.
      if (rows.length)
        await tx.query('update broadcasts set stopped_at=now(),stopped_by=$2 where id=$1', [
          action.id,
          actor,
        ]);
      else await tx.query('delete from broadcasts where id=$1', [action.id]);
      return log('discarded');
    }
  }
}

export type BroadcastView = {
  id: string;
  name: string;
  channel: string | null;
  audience: Audience;
  en: string | null;
  ar: string | null;
  templates: Workflow['templates'];
  due: string | null;
  /** The same moment as the form writes it, in the business's own time. */
  dueLocal: string | null;
  perMinute: number;
  state: 'draft' | 'asked' | 'scheduled' | 'sending' | 'done' | 'stopped';
  revision: string;
  createdBy: string;
  askedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  stoppedBy: string | null;
  stoppedAt: string | null;
  waiting: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  replied: number;
  /** People who asked for no more within a week of getting it. */
  left: number;
  missed: { reason: string; count: number }[];
  /** Why some of those waiting are held back. The rest wait for their turn. */
  held: { reason: string; count: number }[];
};
export type Broadcasts = {
  rows: BroadcastView[];
  next: string | null;
  mayEdit: boolean;
  mayApprove: boolean;
  paused: { by: string; at: string; everything: boolean } | null;
  channels: { id: string; kind: ChannelKind; name: string | null }[];
  practice: boolean;
  templates: Template[];
  options: {
    labels: { id: string; name: string; archived: boolean }[];
    interests: string[];
    countries: string[];
    products: { id: string; name: string }[];
  };
};
const pageSize = 20;
const optionLimit = 60;

const reasonsOf = (state: string) => `coalesce((
  select json_agg(json_build_object('reason',r.reason,'count',r.count) order by r.count desc,r.reason) from (
    select o.reason,count(*)::int count from outreach o where o.broadcast_id=b.id and not o.test and o.state='${state}'
      and o.reason is not null group by o.reason) r),'[]'::json)`;

async function list(
  tx: Transaction,
  role: string,
  filters: { cursor?: [string, string] },
): Promise<Broadcasts> {
  const [before, after] = filters.cursor ?? [null, null];
  const { rows } = await tx.query<BroadcastView & { created: string }>(
    `select b.id,b.name,b.channel_id channel,b.audience,b.text_en en,b.text_ar ar,b.templates,b.due_at due,
       to_char(b.due_at at time zone w.time_zone,'YYYY-MM-DD"T"HH24:MI') "dueLocal",b.per_minute "perMinute",${stamp} revision,
       maker.name "createdBy",asker.name "askedBy",owner.name "approvedBy",b.approved_at "approvedAt",
       stopper.name "stoppedBy",b.stopped_at "stoppedAt",t.*,
       case when b.stopped_at is not null then 'stopped' when b.approved_at is null then case when b.asked_by is null then 'draft' else 'asked' end
         when b.started_at is null then 'scheduled' when b.planned_at is null or t.waiting>0 then 'sending' else 'done' end state,
       ${reasonsOf('stopped')} missed,${reasonsOf('scheduled')} held,
       to_char(b.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') created
     from broadcasts b join workspaces w on w.id=b.workspace_id
       join memberships maker on (maker.workspace_id,maker.user_id)=(b.workspace_id,b.created_by)
       left join memberships asker on (asker.workspace_id,asker.user_id)=(b.workspace_id,b.asked_by)
       left join memberships owner on (owner.workspace_id,owner.user_id)=(b.workspace_id,b.approved_by)
       left join memberships stopper on (stopper.workspace_id,stopper.user_id)=(b.workspace_id,b.stopped_by)
       cross join lateral (select
         count(*) filter (where o.state='scheduled' or m.state in ('queued','sending','unsure'))::int waiting,
         count(*) filter (where o.state='sent' and coalesce(m.state,'sent') in ('sent','delivered','read'))::int sent,
         count(*) filter (where m.state in ('delivered','read'))::int delivered,
         count(*) filter (where m.state='read')::int read,
         count(*) filter (where o.state='sent' and m.state='failed')::int failed,
         count(*) filter (where o.state='sent' and exists (select 1 from messages i where i.conversation_id=o.conversation_id
           and i.direction='incoming' and not ${byMachine('i')} and i.arrival>m.arrival and i.created_at<o.settled_at+interval '7 days'))::int replied,
         count(*) filter (where o.state='sent' and exists (select 1 from conversation_consent_events e
           where e.conversation_id=o.conversation_id and e.purpose='marketing' and e.status='opt-out'
             and e.recorded_at between o.settled_at and o.settled_at+interval '7 days'))::int "left"
         from outreach o left join messages m on m.id=o.message_id where o.broadcast_id=b.id and not o.test) t
     where not (b.stopped_at is not null and b.approved_at is null)
       and ($1::timestamptz is null or (b.created_at,b.id)<($1::timestamptz,$2::uuid))
     order by b.created_at desc,b.id desc limit ${pageSize + 1}`,
    [before, after],
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const { rows: scope } = await tx.query<{ all: boolean }>(
    "select current_setting('crm.scope',true)='all' \"all\"",
  );
  const { rows: paused } = await tx.query<NonNullable<Broadcasts['paused']>>(
    `select m.name "by",p.paused_at at,p.target='all' everything from outreach_pauses p join memberships m
       on (m.workspace_id,m.user_id)=(p.workspace_id,p.paused_by) where p.target in ('all','workflow:broadcast')
     order by p.target limit 1`,
  );
  const { rows: channels } = await tx.query<Broadcasts['channels'][number]>(
    "select id,kind,name from channels where archived_at is null and kind<>'test' order by kind,name,id",
  );
  // These come from every team's customers. Only somebody who may write a broadcast chooses from them.
  const whole = "current_setting('crm.scope',true)='all'";
  const { rows: found } = await tx.query<Broadcasts['options'] & { practice: boolean }>(
    `select exists (select 1 from conversations where channel_id is null) practice,
       coalesce((select json_agg(json_build_object('id',l.id,'name',l.name,'archived',l.archived_at is not null)
         order by lower(l.name),l.id) from labels l),'[]'::json) labels,
       array(select x from (select unnest(interests) x,count(*) n from contacts where merged_into is null and ${whole} group by 1 order by n desc,x limit ${optionLimit}) l order by x) interests,
       array(select distinct country from contacts where country is not null and merged_into is null and ${whole} order by country) countries,
       coalesce((select json_agg(json_build_object('id',p.id,'name',p.name) order by p.name,p.id) from (
         select id,name from products where active order by name,id limit 200) p),'[]'::json) products`,
  );
  const { practice, ...options } = found[0];
  return {
    rows: page.map(({ created: _, ...row }) => row),
    next: rows.length > pageSize && last ? encodeCursor(last.created, last.id) : null,
    // One team's manager may look, but a broadcast reaches every team's customers.
    mayEdit: scope[0].all,
    mayApprove: role === 'owner',
    paused: paused[0] ?? null,
    channels,
    practice,
    templates: await listTemplates(tx),
    options,
  };
}

export function broadcasts(
  actor: string,
  workspace: string,
  asked: BroadcastAction | z.infer<typeof broadcastFilters> = { view: 'list' },
) {
  uuid.parse(workspace);
  const action = 'action' in asked ? asked : null;
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Broadcasts | BroadcastPreview> => {
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
      if (!action) return list(tx, member.role, asked as z.infer<typeof broadcastFilters>);
      const { rows } = await tx.query<{ all: boolean }>(
        "select current_setting('crm.scope',true)='all' \"all\"",
      );
      if (!rows[0].all) throw new ClientError(403, 'denied');
      if (action.action === 'preview') return preview(tx, action, member.time_zone);
      await act(tx, member, actor, action);
      return list(tx, member.role, {});
    },
    action ? `broadcast.${action.action}` : 'broadcast.view',
  );
}

/** Broadcasts that wait for an owner's word. */
export const askedBroadcasts = async (tx: Transaction) =>
  (
    await tx.query<{ count: number }>(
      'select count(*)::int count from broadcasts where asked_by is not null and approved_at is null and stopped_at is null',
    )
  ).rows[0].count;

const startSize = 500;
/** Plans one message for each person, spread over time. A long list is planned in steps, and a repeat adds nobody twice. */
export async function startBroadcast({ workspace_id: workspace, subject: id }: Job) {
  await scoped('', workspace, async (tx) => {
    const row = await requireBroadcast(tx, id).catch((error) => {
      if (error instanceof ClientError && error.status === 404) return null;
      throw error;
    });
    if (!row?.approved_at || row.planned_at || row.stopped_at) return;
    await tx.query('update broadcasts set started_at=coalesce(started_at,now()) where id=$1', [id]);
    const { rows } = await tx.query<{ id: string; wait: number }>(
      `with ${people},had as materialized (select c.contact_id,coalesce(c.person_key,c.contact_id::text) person from outreach o
           join conversations c on c.id=o.conversation_id where o.broadcast_id=$3 and not o.test),
         next as (select r.id,r.contact_id,(select count(*) from had)+row_number() over (order by r.at desc,r.id)-1 place from ranked r
           where ${reached.replace('place', 'r.place')} and not exists (select 1 from had where had.contact_id=r.contact_id)
             and not exists (select 1 from had where had.person=r.person) order by r.at desc,r.id limit ${startSize})
       insert into outreach (workspace_id,workflow,broadcast_id,conversation_id,anchor,send_key,due_at,first_due_at)
       select $4,'broadcast',$3,n.id,coalesce((select max(m.arrival) from messages m where m.conversation_id=n.id),0),
         'broadcast:'||$3||':'||n.contact_id,f.due,f.due from next n join broadcasts b on b.id=$3
         cross join lateral (select greatest(b.started_at,b.due_at)+make_interval(secs=>n.place*60.0/b.per_minute) due) f
       on conflict (workspace_id,send_key) do nothing returning id,greatest(0,ceil(extract(epoch from due_at-now())))::int wait`,
      [row.channel_id, row.audience, id, workspace],
    );
    await tx.query(
      `insert into jobs (workspace_id,kind,subject,run_at)
       select $1,'outreach.send',x.id,now()+make_interval(secs=>x.wait) from unnest($2::text[],$3::int[]) x(id,wait)
       on conflict (workspace_id,kind,subject) do nothing`,
      [workspace, rows.map((one) => one.id), rows.map((one) => one.wait)],
    );
    if (rows.length === startSize) return enqueue(tx, workspace, 'broadcast.start', id);
    await tx.query('update broadcasts set planned_at=now() where id=$1', [id]);
    await audit(tx, workspace, 'system', 'broadcast.started', id);
  });
}

/** Picks up a broadcast whose start gave up during a long outage. */
export async function resumeBroadcasts(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ id: string }>(
    `select b.id from broadcasts b where b.approved_at is not null and b.planned_at is null and b.stopped_at is null
       and greatest(b.due_at,b.approved_at)<now()-interval '10 minutes'
       and not exists (select 1 from jobs j where j.kind='broadcast.start' and j.subject=b.id::text and j.failed_at is null)`,
  );
  for (const { id } of rows) await enqueue(tx, workspace, 'broadcast.start', id);
}
