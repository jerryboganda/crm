import { z } from 'zod';
import { audit, inScope, membership, readsInbox } from './access.ts';
import { controls } from './csv.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';

export const fieldTypes = ['text', 'number', 'date', 'choice'] as const;
export type FieldType = (typeof fieldTypes)[number];
/** `value` is what files and programs see. It is the English name the choice was first given, and it stays. */
export type FieldOption = { value: string; en: string; ar: string; retired?: boolean };
export type FieldValue = string | number | null;
/** What customer fields and the attributes of items have in common. */
export type Definition = {
  id: string;
  key: string;
  en: string;
  ar: string;
  type: FieldType;
  options: FieldOption[];
};
export type CustomField = Definition & { required: boolean };
export type ContactField = CustomField & { value: FieldValue };
/** In use at one time. Archived ones do not count. */
export const fieldLimit = 30;
export const optionLimit = 50;

/** Columns the customer file already has, which a field of the business may not take over. */
export const ownColumns = [
  'customer_id',
  'name',
  'phone',
  'phones',
  'email',
  'emails',
  'country',
  'language',
  'time_zone',
  'interests',
  'labels',
  'first_seen',
  'last_message',
  'conversations',
  'opportunities',
  'paid_orders',
  'net_receipts',
  'marketing_consent',
] as const;

export const definitionColumns = 'f.id,f.key,f.label_en en,f.label_ar ar,f.type,f.options';
const fieldColumns = `${definitionColumns},f.required`;
const fieldJson = `'id',f.id,'key',f.key,'en',f.label_en,'ar',f.label_ar,'type',f.type,'options',f.options,'required',f.required`;
const valueJson =
  'coalesce(to_jsonb(v.text_value),to_jsonb(trim_scale(v.number_value)),to_jsonb(v.date_value))';

/** Every field in use with what this contact has in it, as JSON for a query that reads contacts under this name. */
export const fieldsOf = (contact: string) => `coalesce((select json_agg(json_build_object(${fieldJson},
    'value',${valueJson}) order by f.position,f.id) from custom_fields f left join contact_field_values v
    on (v.workspace_id,v.field_id,v.contact_id)=(f.workspace_id,f.id,${contact}.id) where f.archived_at is null),'[]'::json)`;

/** The filled-in fields of a contact as one object of keys and values, for files and programs. */
export const valuesOf = (
  contact: string,
) => `coalesce((select json_object_agg(f.key,${valueJson} order by f.position,f.id)
    from contact_field_values v join custom_fields f on (f.workspace_id,f.id)=(v.workspace_id,v.field_id)
    where (v.workspace_id,v.contact_id)=(${contact}.workspace_id,${contact}.id) and f.archived_at is null
      and ${valueJson} is not null),'{}'::json)`;

/** Whether what somebody typed appears in a field of this contact. A choice is found under both its names. */
export const fieldsMatch = (
  contact: string,
  pattern: string,
) => `exists (select 1 from contact_field_values v join custom_fields f on (f.workspace_id,f.id)=(v.workspace_id,v.field_id)
    where (v.workspace_id,v.contact_id)=(${contact}.workspace_id,${contact}.id) and f.archived_at is null and case f.type
      when 'text' then v.text_value ilike ${pattern}
      when 'choice' then exists (select 1 from jsonb_array_elements(f.options) o where o->>'value'=v.text_value
        and (o->>'en' ilike ${pattern} or o->>'ar' ilike ${pattern}))
      else ${valueJson}#>>'{}' ilike translate(${pattern},'٠١٢٣٤٥٦٧٨٩٫','0123456789.') end)`;

export const fieldFilters = z
  .strictObject({
    field: uuid,
    /** Any one of these, for text and choices. */
    values: z.string().trim().min(1).max(500).array().max(optionLimit),
    /** Both ends count, for numbers and dates. */
    from: z.string().trim().min(1).max(20).nullable(),
    to: z.string().trim().min(1).max(20).nullable(),
  })
  .refine(({ values, from, to }) => values.length > 0 || from !== null || to !== null)
  .array()
  .max(fieldLimit);
export type FieldFilter = z.infer<typeof fieldFilters>[number];

/** Whether a contact meets every filter in this JSON list. A field that was archived since keeps its say. */
export const meetsFilters = (
  contact: string,
  filters: string,
) => `not exists (select 1 from jsonb_array_elements(${filters}) x
    where not exists (select 1 from contact_field_values v
      where (v.workspace_id,v.contact_id,v.field_id)=(${contact}.workspace_id,${contact}.id,(x->>'field')::uuid)
      and case when v.text_value is not null then x->'values' ? v.text_value
        when v.number_value is not null then v.number_value between coalesce((x->>'from')::numeric,v.number_value)
          and coalesce((x->>'to')::numeric,v.number_value)
        else v.date_value between coalesce((x->>'from')::date,v.date_value) and coalesce((x->>'to')::date,v.date_value) end))`;

export const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** Reads what somebody gave for a field. A choice is named by its value. Undefined means that it does not fit. */
export function readValue(
  { type, options }: Pick<Definition, 'type' | 'options'>,
  given: unknown,
): FieldValue | undefined {
  if (given === null) return null;
  if (typeof given !== 'string' && typeof given !== 'number') return undefined;
  const text = String(given).trim();
  if (!text) return null;
  if (type === 'text') return text.length <= 500 && !controls.test(text) ? text : undefined;
  if (type === 'choice') return options.find(({ value }) => value === text)?.value;
  const plain = text
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace('٫', '.');
  if (type === 'number') return /^-?\d{1,11}(\.\d{1,4})?$/.test(plain) ? Number(plain) : undefined;
  return z.iso.date().safeParse(plain).success && plain >= '1900' && plain < '2200' ? plain : undefined;
}

/** A sheet holds the names people read, so these come before the value that programs use. */
export const choiceOf = ({ options }: Pick<Definition, 'options'>, text: string) =>
  options.find(({ en, ar }) => same(en, text) || same(ar, text)) ??
  options.find(({ value }) => same(value, text));
/** The field or attribute that a column of a sheet is about, by its key or by either of its names. */
export const headed = <One extends Definition>(definitions: One[], heading: string) => {
  const plain = heading.toLowerCase().replace(/[\s-]+/g, '_');
  return definitions.find(({ key, en, ar }) => key === plain || same(en, heading) || same(ar, heading));
};

/** Refuses a filter that its field cannot answer, and writes numbers and days the way the database reads them. */
export async function checkFilters(tx: Transaction, filters: FieldFilter[]): Promise<FieldFilter[]> {
  if (!filters.length) return [];
  const { rows } = await tx.query<Pick<CustomField, 'id' | 'type'>>(
    'select id,type from custom_fields where id=any($1::uuid[])',
    [filters.map(({ field }) => field)],
  );
  return filters.map(({ field, values, from, to }) => {
    const known = rows.find(({ id }) => id === field);
    if (!known) throw new ClientError(404, 'missing', { subject: field });
    const listed = known.type === 'text' || known.type === 'choice';
    const ends = [from, to].filter((end) => end !== null);
    if (listed ? ends.length || !values.length : values.length || !ends.length)
      throw new ClientError(400, 'fieldValue');
    const end = (given: string | null) => {
      const value = readValue({ type: known.type, options: [] }, given);
      if (value === undefined) throw new ClientError(400, 'fieldValue');
      return value === null ? null : String(value);
    };
    return { field, values, from: end(from), to: end(to) };
  });
}

export type FieldChange = {
  contact: string;
  field: Pick<CustomField, 'id' | 'type'>;
  value: FieldValue;
  /** The customer's message that the agent read it in. Left out, a person or a file says it. */
  message?: string;
};
/** A value that was kept, with the date that stood there before. */
export type Written = { contact: string; field: string; was: string | null };
/**
 * Keeps values and returns what took one, for `leaveMissed` to look at. What the agent read never replaces what somebody
 * entered, and a box that somebody emptied counts as entered.
 */
export async function writeValues(tx: Transaction, workspace: string, changes: FieldChange[]) {
  if (!changes.length) return [];
  const { rows } = await tx.query<Written>(
    `with old as (select v.contact_id,v.field_id,v.date_value::text was from contact_field_values v
       join jsonb_to_recordset($1::jsonb) x(contact uuid,field uuid) on (x.contact,x.field)=(v.contact_id,v.field_id))
     insert into contact_field_values as v (workspace_id,contact_id,field_id,text_value,number_value,date_value,message_id)
     select $2,x.contact,x.field,x.text,x.number,x.date,x.message
     from jsonb_to_recordset($1::jsonb) x(contact uuid,field uuid,text text,number numeric,date date,message uuid)
     on conflict (workspace_id,contact_id,field_id) do update set text_value=excluded.text_value,
       number_value=excluded.number_value,date_value=excluded.date_value,message_id=excluded.message_id,updated_at=now()
       where excluded.message_id is null or v.message_id is not null
     returning field_id field,contact_id contact,
       (select o.was from old o where (o.contact_id,o.field_id)=(v.contact_id,v.field_id)) was`,
    [
      JSON.stringify(
        changes.map(({ contact, field: { id, type }, value, message }) => ({
          contact,
          message,
          field: id,
          [type === 'choice' ? 'text' : type]: value,
        })),
      ),
      workspace,
    ],
  );
  return rows;
}

/** Keeps what staff entered on one customer. Fields that are not named stay as they are. */
export async function saveFields(
  tx: Transaction,
  workspace: string,
  contact: string,
  given: Record<string, FieldValue>,
): Promise<Written[]> {
  // Held, so that a choice cannot be taken away between this check and the write.
  const { rows: fields } = await tx.query<ContactField & { archived: boolean }>(
    `select ${fieldColumns},f.archived_at is not null archived,(select ${valueJson} from contact_field_values v
       where v.contact_id=$1 and v.field_id=f.id) value from custom_fields f order by f.position,f.id for share`,
    [contact],
  );
  const stranger = Object.keys(given).find((id) => !fields.some((field) => field.id === id));
  if (stranger) throw new ClientError(404, 'missing', { subject: stranger });
  const changes: FieldChange[] = [];
  for (const field of fields) {
    // One that was archived while the form stood open has nowhere to show, so it is left alone.
    if (field.archived) continue;
    const asked = field.id in given ? given[field.id] : field.value;
    // What it already holds may stay, even where the rules would not take it today.
    const value = asked === field.value ? asked : readValue(field, asked);
    const retired = field.options.some((option) => option.retired && option.value === value);
    if (value === undefined || (retired && value !== field.value)) throw new ClientError(400, 'fieldValue');
    if (value === null && field.required) throw new ClientError(400, 'fieldRequired');
    if (value !== field.value) changes.push({ contact, field, value });
  }
  return writeValues(tx, workspace, changes);
}

export const fieldsInUse = async (tx: Transaction) =>
  (
    await tx.query<CustomField>(
      `select ${fieldColumns} from custom_fields f where f.archived_at is null order by f.position,f.id`,
    )
  ).rows;

const label = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine((value) => !controls.test(value));
const labels = { en: label, ar: label };
const revision = z.iso.datetime({ precision: 6 });
const distinct = (options: { en: string; ar: string }[]) =>
  (['en', 'ar'] as const).every(
    (name) => new Set(options.map((option) => option[name].toLowerCase())).size === options.length,
  );
/** Creates, changes, orders and archives definitions. `settings` is what one kind has beyond its name and type. */
export const definitionAction = <Settings extends z.ZodRawShape>(settings: Settings) =>
  z.discriminatedUnion('action', [
    z
      .strictObject({
        action: z.literal('create'),
        ...labels,
        type: z.enum(fieldTypes),
        ...settings,
        options: z.strictObject(labels).array().max(optionLimit).refine(distinct, 'optionRepeated'),
      })
      .refine((given) => {
        const { type, options } = given as unknown as { type: FieldType; options: unknown[] };
        return (type === 'choice') === options.length > 0;
      }),
    z.strictObject({
      action: z.literal('change'),
      id: uuid,
      revision,
      ...labels,
      ...settings,
      options: z
        // A name of 60 letters that was taken before has a number after it.
        .strictObject({ value: z.string().max(70).optional(), ...labels })
        .array()
        .max(optionLimit)
        .refine(distinct, 'optionRepeated'),
    }),
    z.strictObject({ action: z.literal('move'), id: uuid, by: z.union([z.literal(-1), z.literal(1)]) }),
    z.strictObject({ action: z.literal('archive'), id: uuid }),
    z.strictObject({ action: z.literal('restore'), id: uuid }),
  ]);
export const customFieldAction = definitionAction({ required: z.boolean() });

type Names = { en: string; ar: string };
type DefinitionAction =
  | ({ action: 'create'; type: FieldType; options: Names[] } & Names)
  | ({ action: 'change'; id: string; revision: string; options: (Names & { value?: string })[] } & Names)
  | { action: 'move'; id: string; by: -1 | 1 }
  | { action: 'archive' | 'restore'; id: string };
/** Where one kind of definition is kept, and what sets it apart from the others. */
type DefinitionList = {
  table: 'custom_fields' | 'product_attributes';
  /** How the log names what was done to one. */
  log: 'field' | 'attribute';
  /** The column behind each setting of its own. */
  settings: Record<string, string>;
  /** Names that a file gives to columns of its own. */
  own: readonly string[];
  /** Selects as `value` every choice that something still has, for the definition $1. */
  held: string;
};
const contactFields: DefinitionList = {
  table: 'custom_fields',
  log: 'field',
  settings: { required: 'required' },
  own: ownColumns,
  held: `select distinct text_value "value" from contact_field_values where field_id=$1`,
};

/** The name for files and programs, from the English label where that has Latin letters. */
function keyFor(en: string, taken: string[], own: readonly string[]) {
  const start =
    en
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[_0-9]+|_+$/g, '')
      .slice(0, 34)
      .replace(/_+$/, '') || 'field';
  for (let next = 1; ; next++) {
    const key = next === 1 ? start : `${start}_${next}`;
    if (!taken.includes(key) && !own.includes(key)) return key;
  }
}

/** A choice keeps its value for good. One that is taken away stays only for the customers who already have it. */
function optionsFrom(
  asked: { value?: string; en: string; ar: string }[],
  old: FieldOption[],
  held: (string | null)[],
): FieldOption[] {
  const kept = asked.map(({ value, en, ar }) => {
    if (value === undefined)
      return { value: old.find((one) => one.retired && same(one.en, en))?.value, en, ar };
    if (!old.some((one) => one.value === value)) throw new ClientError(409, 'fieldChanged');
    return { value, en, ar };
  });
  const used = [...old.map(({ value }) => value)];
  const options = kept.map(({ value, en, ar }) => {
    let own = value;
    for (let next = 1; own === undefined; next++) {
      const name = next === 1 ? en : `${en} ${next}`;
      if (!used.some((one) => same(one, name))) own = name;
    }
    used.push(own);
    return { value: own, en, ar };
  });
  if (new Set(options.map(({ value }) => value)).size !== options.length)
    throw new ClientError(400, 'invalid');
  const gone = old.filter(({ value }) => !options.some((one) => one.value === value) && held.includes(value));
  return [...options, ...gone.map(({ value, en, ar }) => ({ value, en, ar, retired: true }))];
}

export const stamp = `to_char(f.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** Carries out one change to a list of definitions. The caller has checked who asks. */
export async function define(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: DefinitionAction,
  { table, log: called, settings, own, held }: DefinitionList,
) {
  const names = Object.keys(settings);
  const columns = Object.values(settings);
  type Settings = Record<string, string | boolean | null>;
  const settingsOf = (from: object): Settings =>
    Object.fromEntries(names.map((name) => [name, (from as Settings)[name]]));
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,480048))', [workspace]);
  const { rows } = await tx.query<Definition & { archived: boolean; revision: string }>(
    `select ${definitionColumns},${names.map((name) => `f.${settings[name]} "${name}"`).join(',')},
       f.archived_at is not null archived,${stamp} revision from ${table} f order by f.position,f.id for update`,
  );
  const active = rows.filter(({ archived }) => !archived);
  const field = 'id' in action ? rows.find(({ id }) => id === action.id) : undefined;
  if ('id' in action && !field) throw new ClientError(404, 'missing', { subject: action.id });
  /** Two boxes with one name on a form would leave staff guessing. */
  const requireName = ({ en, ar }: { en: string; ar: string }) => {
    if (active.some((one) => one !== field && (same(one.en, en) || same(one.ar, ar))))
      throw new ClientError(409, 'fieldExists');
  };
  const requireRoom = () => {
    if (active.length >= fieldLimit) throw new ClientError(409, 'fieldLimit');
  };
  const log = (name: string, id: string, detail: Parameters<typeof audit>[5] = null) =>
    audit(tx, workspace, actor, `${called}.${name}`, id, detail);
  switch (action.action) {
    case 'create': {
      requireRoom();
      requireName(action);
      const id = crypto.randomUUID();
      const key = keyFor(
        action.en,
        rows.map((one) => one.key),
        own,
      );
      await tx.query(
        `insert into ${table} (workspace_id,id,key,label_en,label_ar,type,options,${columns.join(',')},position)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb,${columns.map((_, index) => `$${index + 8}`).join(',')},
           (select coalesce(max(position),0)+1 from ${table}))`,
        [
          workspace,
          id,
          key,
          action.en,
          action.ar,
          action.type,
          JSON.stringify(optionsFrom(action.options, [], [])),
          ...Object.values(settingsOf(action)),
        ],
      );
      return log('created', id, { after: { key, type: action.type, ...settingsOf(action) } });
    }
    case 'change': {
      if (field!.archived || field!.revision !== action.revision) throw new ClientError(409, 'fieldChanged');
      if ((field!.type === 'choice') !== action.options.length > 0) throw new ClientError(400, 'invalid');
      requireName(action);
      const kept =
        field!.type === 'choice' ? (await tx.query<{ value: string | null }>(held, [action.id])).rows : [];
      await tx.query(
        `update ${table} set label_en=$2,label_ar=$3,options=$4::jsonb,updated_at=clock_timestamp(),
           ${columns.map((column, index) => `${column}=$${index + 5}`).join(',')} where id=$1`,
        [
          action.id,
          action.en,
          action.ar,
          JSON.stringify(
            optionsFrom(
              action.options,
              field!.options,
              kept.map(({ value }) => value),
            ),
          ),
          ...Object.values(settingsOf(action)),
        ],
      );
      return log('changed', action.id, { before: settingsOf(field!), after: settingsOf(action) });
    }
    case 'move': {
      const place = active.indexOf(field!);
      const other = active[place + action.by];
      if (place < 0 || !other) return;
      active[place + action.by] = field!;
      active[place] = other;
      await tx.query(
        `update ${table} f set position=x.position from unnest($1::uuid[]) with ordinality x(id,position) where f.id=x.id`,
        [[...active, ...rows.filter(({ archived }) => archived)].map(({ id }) => id)],
      );
      return log('moved', action.id);
    }
    case 'archive': {
      if (field!.archived) return;
      await tx.query(`update ${table} set archived_at=now(),updated_at=clock_timestamp() where id=$1`, [
        action.id,
      ]);
      return log('archived', action.id);
    }
    case 'restore': {
      if (!field!.archived) return;
      requireRoom();
      requireName(field!);
      await tx.query(
        `update ${table} set archived_at=null,updated_at=clock_timestamp(),position=(select max(position)+1 from ${table}) where id=$1`,
        [action.id],
      );
      return log('restored', action.id);
    }
  }
}

export type FieldRow = CustomField & {
  archived: boolean;
  revision: string;
  /** How many customers have something in it. Null for those who may not change it. */
  used: number | null;
};
export type CustomFields = {
  rows: FieldRow[];
  /** The most common words in each text field, from customers this person can open. */
  known: Record<string, string[]>;
  mayEdit: boolean;
};

export function customFields(actor: string, workspace: string, action?: z.infer<typeof customFieldAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<CustomFields> => {
      const { role } = await membership(tx, workspace, actor);
      if (!readsInbox(role)) throw new ClientError(403, 'denied');
      const { rows: scope } = await tx.query<{ all: boolean }>(
        "select current_setting('crm.scope',true)='all' \"all\"",
      );
      // The fields are shared by every team, so one team's manager may only fill them in.
      const mayEdit = role === 'owner' || (role === 'manager' && scope[0].all);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await define(tx, workspace, actor, action, contactFields);
      }
      const { rows } = await tx.query<FieldRow>(
        `select ${fieldColumns},f.archived_at is not null archived,${stamp} revision,
           case when $1 then coalesce(u.used,0) end used
         from custom_fields f left join (select v.field_id,count(*)::int used from contact_field_values v
           where $1 and ${valueJson} is not null group by 1) u on u.field_id=f.id order by f.position,f.id`,
        [mayEdit],
      );
      const { rows: known } = await tx.query<{ id: string; words: string[] }>(
        `select id,array_agg(word order by word) words from (select v.field_id id,v.text_value word,
             row_number() over (partition by v.field_id order by count(*) desc,v.text_value) place
           from contact_field_values v join custom_fields f on (f.workspace_id,f.id)=(v.workspace_id,v.field_id)
           where f.type='text' and v.text_value is not null
             and exists (select 1 from conversations c where c.contact_id=v.contact_id and ${inScope('c')})
           group by 1,2) k where place<=60 group by id`,
      );
      return { rows, known: Object.fromEntries(known.map(({ id, words }) => [id, words])), mayEdit };
    },
    action ? `field.${action.action}` : 'field.view',
  );
}
