import { z } from 'zod';
import { nextColour } from './accent.ts';
import { audit, membership, type Membership, readsInbox } from './access.ts';
import { controls, separators } from './csv.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';

export type Label = { id: string; name: string; colour: string };
/** In use at one time. Archived ones do not count. */
export const labelLimit = 100;
/** On one customer. */
export const labelsEach = 20;

const held = (contact: string) =>
  `(h.workspace_id,h.contact_id)=(${contact}.workspace_id,${contact}.id) and h.removed_at is null`;
const shown = (
  contact: string,
) => `from contact_labels h join labels l on (l.workspace_id,l.id)=(h.workspace_id,h.label_id)
    where ${held(contact)} and l.archived_at is null`;

/** The labels in use on this contact, as JSON for a query that reads contacts under this name. */
export const labelsOf = (contact: string) =>
  `coalesce((select json_agg(json_build_object('id',l.id,'name',l.name,'colour',l.colour) order by lower(l.name),l.id)
    ${shown(contact)}),'[]'::json)`;

/** Only their names, for files and programs. */
export const labelNames = (contact: string) =>
  `array(select l.name ${shown(contact)} order by lower(l.name),l.id)`;

/** Whether the contact has any label of this SQL list. One that was archived since keeps its say. */
export const hasLabel = (contact: string, ids: string) =>
  `exists (select 1 from contact_labels h where ${held(contact)} and h.label_id=any(${ids}))`;

/** Capitals and extra spaces make no other label. */
const tidy = (name: string) => name.replace(/\s+/gu, ' ').trim();
const key = (name: string) => tidy(name).toLowerCase();

const longest = 60;
/** A name that a person types: one line, without stray spaces. */
export const plainName = (most: number) =>
  z
    .string()
    .transform(tidy)
    .pipe(
      z
        .string()
        .min(1)
        .max(most)
        .refine((value) => !controls.test(value)),
    );
const name = plainName(longest);
const colour = z
  .string()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/);
export const labelAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name, colour }),
  z.strictObject({
    action: z.literal('change'),
    id: uuid,
    revision: z.iso.datetime({ precision: 6 }),
    /** One from before the rules may be longer, and keeps its name when only the colour changes. */
    name: plainName(140),
    colour,
  }),
  z.strictObject({ action: z.literal('archive'), id: uuid }),
  z.strictObject({ action: z.literal('restore'), id: uuid }),
]);
type LabelAction = z.infer<typeof labelAction>;

const stamp = `to_char(l.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
type Known = Label & { archived: boolean; revision: string };
/** Held until the transaction ends, so that no two labels take one name. */
async function holdLabels(tx: Transaction, workspace: string) {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,510051))', [workspace]);
  return (
    await tx.query<Known>(
      `select l.id,l.name,l.colour,l.archived_at is not null archived,${stamp} revision from labels l order by lower(l.name),l.id for update`,
    )
  ).rows;
}

export async function insertLabels(tx: Transaction, workspace: string, actor: string, made: Label[]) {
  for (const { id, name, colour } of made) {
    await tx.query('insert into labels (workspace_id,id,name,colour) values ($1,$2,$3,$4)', [
      workspace,
      id,
      name,
      colour,
    ]);
    await audit(tx, workspace, actor, 'label.created', id, { after: { name, colour } });
  }
}

async function act(tx: Transaction, workspace: string, actor: string, action: LabelAction) {
  const rows = await holdLabels(tx, workspace);
  const label = 'id' in action ? rows.find(({ id }) => id === action.id) : undefined;
  if ('id' in action && !label) throw new ClientError(404, 'missing', { subject: action.id });
  const twins = (name: string) => rows.filter((one) => one !== label && key(one.name) === key(name));
  const requireName = (name: string) => {
    if (name.length > longest) throw new ClientError(400, 'invalid');
    if (separators.test(` ${name} `)) throw new ClientError(400, 'labelName');
    const [twin] = twins(name);
    if (twin) throw new ClientError(409, twin.archived ? 'labelArchived' : 'labelExists');
  };
  const requireRoom = () => {
    if (rows.filter(({ archived }) => !archived).length >= labelLimit)
      throw new ClientError(409, 'labelLimit');
  };
  const log = (did: string, detail: Parameters<typeof audit>[5] = null) =>
    audit(tx, workspace, actor, `label.${did}`, label!.id, detail);
  switch (action.action) {
    case 'create':
      requireRoom();
      requireName(action.name);
      return insertLabels(tx, workspace, actor, [
        { id: crypto.randomUUID(), name: action.name, colour: action.colour },
      ]);
    case 'change':
      if (label!.archived || label!.revision !== action.revision) throw new ClientError(409, 'labelChanged');
      if (action.name !== label!.name) requireName(action.name);
      await tx.query('update labels set name=$2,colour=$3,updated_at=clock_timestamp() where id=$1', [
        action.id,
        action.name,
        action.colour,
      ]);
      return log('changed', {
        before: { name: label!.name, colour: label!.colour },
        after: { name: action.name, colour: action.colour },
      });
    case 'archive':
    case 'restore': {
      const archive = action.action === 'archive';
      if (label!.archived === archive) return;
      if (!archive) {
        requireRoom();
        // It keeps the name it had, also one from before the rules for new names.
        if (twins(label!.name).some(({ archived }) => !archived)) throw new ClientError(409, 'labelExists');
      }
      await tx.query(
        'update labels set archived_at=case when $2 then now() end,updated_at=clock_timestamp() where id=$1',
        [action.id, archive],
      );
      return log(archive ? 'archived' : 'restored');
    }
  }
}

/** Puts a label on a customer or takes it off, and says whether that changed anything. */
export async function labelContact(
  tx: Transaction,
  workspace: string,
  contact: string,
  { label, on }: { label: string; on: boolean },
) {
  // Held, so that it cannot be archived between this check and the write.
  const { rows } = await tx.query<{ archived: boolean }>(
    'select archived_at is not null archived from labels where id=$1 for share',
    [label],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: label });
  if (on && rows[0].archived) throw new ClientError(409, 'labelGone');
  const { rows: changed } = await tx.query(
    on
      ? `insert into contact_labels (workspace_id,contact_id,label_id) values ($1,$2,$3)
         on conflict (workspace_id,contact_id,label_id) do update set applied_at=now(),removed_at=null
           where contact_labels.removed_at is not null returning 1`
      : `update contact_labels set removed_at=now() where workspace_id=$1 and contact_id=$2 and label_id=$3
           and removed_at is null returning 1`,
    [workspace, contact, label],
  );
  if (!changed.length) return false;
  if (on) {
    const { rows: count } = await tx.query<{ total: number }>(
      `select count(*)::int total from contact_labels h join labels l on (l.workspace_id,l.id)=(h.workspace_id,h.label_id)
       where h.contact_id=$1 and h.removed_at is null and l.archived_at is null`,
      [contact],
    );
    if (count[0].total > labelsEach) throw new ClientError(409, 'labelsFull');
  }
  return true;
}

/**
 * Finds the labels in use that a file names. One that nobody has made yet is new when the reader may make labels, and
 * otherwise it stays unknown, as an archived one always does. Lock the customers first, as a tap on a label does.
 */
export async function labelsNamed(
  tx: Transaction,
  workspace: string,
  names: string[],
  mayCreate: boolean,
): Promise<{ found: (Label | null)[]; fresh: Label[] }> {
  const rows = await holdLabels(tx, workspace);
  const active: Label[] = rows.filter(({ archived }) => !archived);
  const fresh: Label[] = [];
  const found = names.map((given) => {
    const known = [...active, ...fresh].find((one) => key(one.name) === key(given));
    if (known) return known;
    const read = name.safeParse(given);
    if (!mayCreate || !read.success || rows.some((one) => key(one.name) === key(given))) return null;
    const colour = nextColour([...active, ...fresh].map((one) => one.colour));
    const made = { id: crypto.randomUUID(), name: read.data, colour };
    fresh.push(made);
    return made;
  });
  if (fresh.length && active.length + fresh.length > labelLimit) throw new ClientError(409, 'labelLimit');
  return { found, fresh };
}

/** Gives each customer exactly these labels. Archived ones that a customer had stay as they are. */
export async function writeLabels(
  tx: Transaction,
  workspace: string,
  changes: { contact: string; labels: string[] }[],
) {
  const asked = JSON.stringify(changes);
  await tx.query(
    `update contact_labels h set removed_at=now() from jsonb_to_recordset($1::jsonb) x(contact uuid,labels uuid[]),labels l
     where h.contact_id=x.contact and l.id=h.label_id and l.archived_at is null and h.removed_at is null
       and h.label_id<>all(x.labels)`,
    [asked],
  );
  await tx.query(
    `insert into contact_labels (workspace_id,contact_id,label_id)
     select $2,x.contact,y.label from jsonb_to_recordset($1::jsonb) x(contact uuid,labels uuid[]) cross join unnest(x.labels) y(label)
     on conflict (workspace_id,contact_id,label_id) do update set applied_at=now(),removed_at=null
       where contact_labels.removed_at is not null`,
    [asked, workspace],
  );
}

/** The labels are shared by every team, so one team's manager may only put them on customers. */
export async function managesLabels(tx: Transaction, role: Membership['role']) {
  if (role !== 'manager') return role === 'owner';
  const { rows } = await tx.query<{ all: boolean }>("select current_setting('crm.scope',true)='all' \"all\"");
  return rows[0].all;
}

export type LabelRow = Label & {
  archived: boolean;
  revision: string;
  /** How many customers have it. Null for those who may not change it. */
  used: number | null;
  /** Among the few that most customers have, which a long list offers first. */
  common: boolean;
};
export type Labels = { rows: LabelRow[]; mayEdit: boolean };
const commonOnes = 8;

export function labels(actor: string, workspace: string, action?: LabelAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Labels> => {
      const { role } = await membership(tx, workspace, actor);
      if (!readsInbox(role)) throw new ClientError(403, 'denied');
      const mayEdit = await managesLabels(tx, role);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await act(tx, workspace, actor, action);
      }
      const { rows } = await tx.query<LabelRow>(
        `select l.id,l.name,l.colour,l.archived_at is not null archived,${stamp} revision,
           case when $1 then coalesce(u.used,0) end used,l.archived_at is null and coalesce(u.place<=${commonOnes},false) common
         from labels l left join (select h.label_id,count(*)::int used,
             row_number() over (order by a.archived_at is null desc,count(*) desc,h.label_id) place
           from contact_labels h join labels a on (a.workspace_id,a.id)=(h.workspace_id,h.label_id)
           where h.removed_at is null group by h.label_id,a.archived_at) u on u.label_id=l.id
         order by lower(l.name),l.id`,
        [mayEdit],
      );
      return { rows, mayEdit };
    },
    action ? `label.${action.action}` : 'label.view',
    !action,
  );
}
