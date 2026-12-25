import type { Inbox } from './chatwoot.ts';
import type { Transaction } from './db.ts';
import type { Language, OutreachKind } from './outreach-text.ts';

export type Template = {
  id: string;
  channel_id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  body: string;
  fields: string[];
  usable: boolean;
};
/** What travels with a message so the message server sends the approved wording and not free text. */
export type TemplateUse = {
  name: string;
  language: string;
  category: string;
  values: Record<string, string>;
};

type Part = { type?: unknown; format?: unknown; text?: unknown; buttons?: unknown };
const placeholders = (text: unknown) =>
  [...String(text ?? '').matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((match) => match[1]);

/** Only plain wording can be filled in here. A picture on top or a link that changes needs a person. */
export function describeTemplate(raw: unknown) {
  const { name, language, category, status, components } = (raw ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || typeof language !== 'string' || !name || !language) return null;
  const parts = (Array.isArray(components) ? components : []) as Part[];
  const part = (type: string) => parts.find((one) => String(one.type).toUpperCase() === type);
  const [body, header, buttons] = [part('BODY'), part('HEADER'), part('BUTTONS')];
  const fixed =
    !header || (String(header.format).toUpperCase() === 'TEXT' && !placeholders(header.text).length);
  const still = !JSON.stringify(buttons?.buttons ?? []).includes('{{');
  return {
    name: name.slice(0, 512),
    language: language.slice(0, 20),
    category: String(category ?? 'UTILITY')
      .toUpperCase()
      .slice(0, 40),
    status: String(status ?? 'UNKNOWN')
      .toUpperCase()
      .slice(0, 40),
    body: String(body?.text ?? '').slice(0, 4000),
    fields: [...new Set(placeholders(body?.text))].slice(0, 20),
    usable: !!body?.text && fixed && still,
  };
}

/** WhatsApp files each template by purpose and may move it later. Selling needs a marketing one; asking how it went does not. */
export const suits = (workflow: OutreachKind, { category }: Pick<Template, 'category'>) =>
  workflow === 'survey' || category === 'MARKETING';

/** Dialects count as their language: `en_GB` serves an English reader. */
export const speaks = ({ language }: Pick<Template, 'language'>, wanted: Language) =>
  language.toLowerCase().split('_')[0] === wanted;

export const ready = ({ status, usable }: Template) => status === 'APPROVED' && usable;

/** The one that a choice by name stands for. Dialects are filed apart, so one that may carry the message comes first. */
export function pick(workflow: OutreachKind, templates: Template[], name: string, language: Language) {
  const named = templates.filter((one) => one.name === name && speaks(one, language));
  return named.find((one) => suits(workflow, one)) ?? named.at(0);
}

/** Keeps this app's copy the same as the provider's list. One that disappears there stops being offered here. */
export async function recordTemplates(tx: Transaction, workspace: string, channel: string, inbox: Inbox) {
  if (!Array.isArray(inbox.message_templates)) return;
  const found = inbox.message_templates.map(describeTemplate).filter((one) => one !== null);
  await tx.query(
    `insert into message_templates (workspace_id,channel_id,name,language,category,status,body,fields,usable)
     select $1,$2,x.name,x.language,x.category,x.status,x.body,x.fields,x.usable from (
       select distinct on (name,language) * from jsonb_to_recordset($3::jsonb) as r(name text,language text,category text,
         status text,body text,fields text[],usable boolean) order by name,language) x
     on conflict (workspace_id,channel_id,name,language) do update set category=excluded.category,status=excluded.status,
       body=excluded.body,fields=excluded.fields,usable=excluded.usable,gone_at=null
     where (message_templates.category,message_templates.status,message_templates.body,message_templates.fields,
       message_templates.usable,message_templates.gone_at)
       is distinct from (excluded.category,excluded.status,excluded.body,excluded.fields,excluded.usable,null::timestamptz)`,
    [workspace, channel, JSON.stringify(found)],
  );
  await tx.query(
    `update message_templates t set gone_at=now() where channel_id=$1 and gone_at is null
       and not exists (select 1 from jsonb_to_recordset($2::jsonb) as r(name text,language text)
         where r.name=t.name and r.language=t.language)`,
    [channel, JSON.stringify(found)],
  );
}

const selected =
  'select id,channel_id,name,language,category,status,body,fields,usable from message_templates where';
/** Every template of every channel, also those that still wait for approval. */
export const listTemplates = async (tx: Transaction) =>
  (await tx.query<Template>(`${selected} gone_at is null order by name,language`)).rows;
/** Those that one channel can send now, or just the one with this name. */
export const readyTemplates = async (tx: Transaction, channel: string, name: string | null = null) =>
  (
    await tx.query<Template>(
      `${selected} channel_id=$1 and ($2::text is null or name=$2) and status='APPROVED' and usable and gone_at is null
       order by name,language`,
      [channel, name],
    )
  ).rows;

export const findTemplate = async (
  tx: Transaction,
  workflow: OutreachKind,
  channel: string,
  name: string,
  language: Language,
) => pick(workflow, await readyTemplates(tx, channel, name), name, language);

/** The very wording someone planned, as WhatsApp files it now. Approval can be withdrawn and the purpose changed. */
export const plannedTemplate = async (tx: Transaction, channel: string, { name, language }: TemplateUse) =>
  (await readyTemplates(tx, channel, name)).find((one) => one.language === language);

export const fillTemplate = ({ body }: Pick<Template, 'body'>, values: Record<string, string>) =>
  body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, field: string) => values[field] ?? whole);
