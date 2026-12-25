import { z } from 'zod';
import { audit, isColleague, leadsAll, type Membership, membership, teamOf } from './access.ts';
import type { ChannelKind } from './channels.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { plainName } from './labels.ts';
import { standing } from './next-person.ts';
import { freeUp } from './routing.ts';
import { limit, type ShareRules } from './share-rules.ts';

export const mostSubjects = 50;
const person = z.string().min(1).max(100);
/** What can say that a chat is about a subject, and the column that keeps it. */
const kinds = { channel: 'channel_id', label: 'label_id', product: 'product_id' } as const;
export type PointerKind = keyof typeof kinds;
const pointer = z.strictObject({ kind: z.enum(['channel', 'label', 'product']), target: uuid });

export const sharingAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('person'),
    member: person,
    /** Null follows the limit of the business. */
    limit: limit.nullable(),
    subjects: uuid.array().max(mostSubjects),
  }),
  z.strictObject({
    action: z.literal('subject'),
    id: uuid.optional(),
    name: plainName(60),
    pointers: pointer.array().max(500),
  }),
  z.strictObject({ action: z.literal('remove'), id: uuid }),
]);
type SharingAction = z.infer<typeof sharingAction>;

export const sharingQuestion = z.strictObject({
  team: uuid.optional(),
  channel: uuid.optional(),
  label: uuid.optional(),
  product: uuid.optional(),
  language: z.enum(['en', 'ar']).optional(),
});

const requireSupervisor = async (tx: Transaction, workspace: string, actor: string) => {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  return member;
};
/** One change at a time: two people cannot give one channel to two subjects, or a person one that is being removed. */
const holdSubjects = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1,108001))', [workspace]);

async function savePerson(
  tx: Transaction,
  workspace: string,
  actor: string,
  { member, limit, subjects }: Extract<SharingAction, { action: 'person' }>,
) {
  await holdSubjects(tx, workspace);
  const wanted = [...new Set(subjects)];
  const { rows: known } = await tx.query('select id from subjects where id=any($1::uuid[])', [wanted]);
  if (known.length !== wanted.length) throw new ClientError(404, 'missing');
  const { rows } = await tx.query<{ limit: number | null; subjects: number }>(
    `select m.chat_limit "limit",(select count(*)::int from member_subjects h
       where (h.workspace_id,h.user_id)=(m.workspace_id,m.user_id)) subjects
     from memberships m where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null and m.role<>'finance' for update`,
    [workspace, member],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  await tx.query('update memberships set chat_limit=$3 where workspace_id=$1 and user_id=$2', [
    workspace,
    member,
    limit,
  ]);
  await tx.query('delete from member_subjects where user_id=$1', [member]);
  await tx.query(
    'insert into member_subjects (workspace_id,user_id,subject_id) select $1,$2,unnest($3::uuid[])',
    [workspace, member, wanted],
  );
  await audit(tx, workspace, actor, 'staff.sharing', member, {
    before: rows[0],
    after: { limit, subjects: wanted.length },
  });
}

async function saveSubject(
  tx: Transaction,
  workspace: string,
  actor: string,
  given: Extract<SharingAction, { action: 'subject' }>,
) {
  await holdSubjects(tx, workspace);
  const { rows: known } = await tx.query<{ id: string; same: boolean }>(
    'select id,lower(name)=lower($1) same from subjects',
    [given.name],
  );
  if (given.id && !known.some(({ id }) => id === given.id)) throw new ClientError(404, 'missing');
  if (known.some(({ id, same }) => same && id !== given.id)) throw new ClientError(409, 'subjectExists');
  if (!given.id && known.length >= mostSubjects) throw new ClientError(409, 'subjectLimit');
  const id = given.id ?? crypto.randomUUID();
  await tx.query(
    given.id
      ? 'update subjects set name=$3 where workspace_id=$1 and id=$2'
      : 'insert into subjects (workspace_id,id,name) values ($1,$2,$3)',
    [workspace, id, given.name],
  );
  await tx.query('delete from subject_pointers where subject_id=$1', [id]);
  for (const kind of Object.keys(kinds) as PointerKind[]) {
    const targets = [
      ...new Set(given.pointers.filter((one) => one.kind === kind).map(({ target }) => target)),
    ];
    if (!targets.length) continue;
    const found = await tx.query(`select 1 from ${kind}s where id=any($1::uuid[])`, [targets]);
    if (found.rows.length !== targets.length) throw new ClientError(404, 'missing');
    const { rows: taken } = await tx.query(
      `select 1 from subject_pointers where ${kinds[kind]}=any($1::uuid[]) limit 1`,
      [targets],
    );
    if (taken.length) throw new ClientError(409, 'subjectTaken');
    await tx.query(
      `insert into subject_pointers (workspace_id,subject_id,${kinds[kind]}) select $1,$2,unnest($3::uuid[])`,
      [workspace, id, targets],
    );
  }
  await audit(tx, workspace, actor, given.id ? 'subject.changed' : 'subject.created', id, {
    after: { name: given.name, pointers: given.pointers.length },
  });
}

async function removeSubject(tx: Transaction, workspace: string, actor: string, id: string) {
  await holdSubjects(tx, workspace);
  await tx.query('delete from subject_pointers where subject_id=$1', [id]);
  await tx.query('delete from member_subjects where subject_id=$1', [id]);
  const { rows } = await tx.query<{ name: string }>('delete from subjects where id=$1 returning name', [id]);
  if (!rows[0]) throw new ClientError(404, 'missing');
  await audit(tx, workspace, actor, 'subject.removed', id, { before: { name: rows[0].name } });
}

/** A channel may have no name of its own, and then goes by its kind. */
type Named = { name: string | null; medium: ChannelKind | null };

const anyChat = { team: null, subject: null, language: null };

async function read(tx: Transaction, member: Membership) {
  const mayEdit = leadsAll(member);
  const { rows: rules } = await tx.query<ShareRules & { on: boolean }>(
    `select auto_assign "on",share_by "by",chat_limit "limit",away_minutes "awayMinutes" from workspaces where id=$1`,
    [member.id],
  );
  const { rows: people } = await tx.query<{
    id: string;
    name: string;
    languages: ('en' | 'ar')[];
    away: boolean;
    limit: number | null;
    subjects: string[];
  }>(
    `select m.user_id id,m.name,m.languages,m.away_since is not null away,m.chat_limit "limit",
       array(select h.subject_id from member_subjects h join subjects s on (s.workspace_id,s.id)=(h.workspace_id,h.subject_id)
         where (h.workspace_id,h.user_id)=(m.workspace_id,m.user_id) order by lower(s.name),s.id) subjects
     from memberships m where m.workspace_id=$1 and m.revoked_at is null and m.role<>'finance' and ${isColleague('m')}
     order by m.name,m.user_id`,
    [member.id],
  );
  const now = new Map((await standing(tx, member.id, anyChat)).map((one) => [one.id, one]));
  const { rows: subjects } = await tx.query<{
    id: string;
    name: string;
    pointers: ({ kind: PointerKind; target: string } & Named)[];
  }>(
    `select s.id,s.name,coalesce(json_agg(json_build_object('kind',p.kind,'target',p.target,'name',p.name,'medium',p.medium)
         order by p.kind,lower(p.name),p.target) filter (where p.target is not null),'[]') pointers
     from subjects s left join lateral (
       select case when p.channel_id is not null then 'channel' when p.label_id is not null then 'label' else 'product' end kind,
         coalesce(p.channel_id,p.label_id,p.product_id) target,coalesce(c.name,l.name,i.name) "name",c.kind medium
       from subject_pointers p left join channels c on (c.workspace_id,c.id)=(p.workspace_id,p.channel_id)
         left join labels l on (l.workspace_id,l.id)=(p.workspace_id,p.label_id)
         left join products i on (i.workspace_id,i.id)=(p.workspace_id,p.product_id)
       where (p.workspace_id,p.subject_id)=(s.workspace_id,s.id)) p on true
     group by s.id,s.name order by lower(s.name),s.id`,
  );
  const { rows: choices } = mayEdit
    ? await tx.query<{ kind: PointerKind | 'team'; id: string } & Named>(
        `select kind,id,name,medium from (select 'channel' kind,id,name,kind medium from channels where archived_at is null
       union all select 'label',id,name,null from labels where archived_at is null
       union all select 'product',id,name,null from products where active
       union all select 'team',id,name,null from teams where archived_at is null) one order by kind,lower(name),id`,
      )
    : { rows: [] };
  return {
    mayEdit,
    rules: rules[0],
    people: people.map((one) => ({
      ...one,
      open: now.get(one.id)?.open ?? 0,
      skipped: now.get(one.id)?.skipped ?? null,
    })),
    subjects,
    /** What the forms offer, so only for whoever may change something. */
    choices,
  };
}
export type Sharing = Awaited<ReturnType<typeof read>>;

/** Who gets which chats, after making one change when there is one to make. */
export function sharing(actor: string, workspace: string, action?: SharingAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await requireSupervisor(tx, workspace, actor);
      if (action) {
        if (!leadsAll(member)) throw new ClientError(403, 'denied');
        if (action.action === 'person') await savePerson(tx, workspace, actor, action);
        else if (action.action === 'subject') await saveSubject(tx, workspace, actor, action);
        else await removeSubject(tx, workspace, actor, action.id);
        // Somebody may have room or a subject now that they did not have before.
        await freeUp(tx, workspace);
      }
      return read(tx, member);
    },
    action ? 'sharing.changed' : undefined,
  );
}

/**
 * Who would get a chat like this one now, and why the others would not. The same list decides about real chats. An item
 * says more than a label and a label more than the channel, as for a real one.
 */
export function wouldGet(actor: string, workspace: string, asked: z.infer<typeof sharingQuestion>) {
  uuid.parse(workspace);
  return scoped(actor, workspace, async (tx) => {
    if (!leadsAll(await requireSupervisor(tx, workspace, actor))) throw new ClientError(403, 'denied');
    const { rows } = await tx.query<{ id: string; name: string }>(
      `select s.id,s.name from subject_pointers p join subjects s on (s.workspace_id,s.id)=(p.workspace_id,p.subject_id)
       where p.product_id=$1 or p.label_id=$2 or p.channel_id=$3
       order by p.product_id is null,p.label_id is null limit 1`,
      [asked.product ?? null, asked.label ?? null, asked.channel ?? null],
    );
    const teams = await tx.query<{ team: string | null }>(
      `select ${teamOf('h')} team from channels h where h.id=$1`,
      [asked.channel ?? null],
    );
    return {
      subject: rows[0] ?? null,
      people: await standing(tx, workspace, {
        // A channel can bring its chats into a team.
        team: asked.team ?? teams.rows[0]?.team ?? null,
        subject: rows[0]?.id ?? null,
        language: asked.language ?? null,
      }),
    };
  });
}
export type WouldGet = Awaited<ReturnType<typeof wouldGet>>;
