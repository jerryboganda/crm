import { createHash } from 'node:crypto';
import { z } from 'zod';
import { metaGraph } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { enqueue, type Job } from './jobs.ts';
import type { MetaEntry } from './meta-messages.ts';
import { open } from './vault.ts';

const id = z
  .union([z.string(), z.number().int().safe()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,30}$/));
const notice = z.object({ page_id: id, form_id: id, leadgen_id: id });
const lead = z.object({
  id,
  form_id: id,
  field_data: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
});

async function access(tx: Transaction, workspace: string, page: string) {
  const { rows } = await tx.query<{ id: string; secret: string; team_id: string | null }>(
    `select c.id,a.secret,c.team_id from channels c
     join comment_access a on (a.workspace_id,a.channel_id)=(c.workspace_id,c.id)
     join meta_grants g on (g.workspace_id,g.channel_id)=(c.workspace_id,c.id)
     join integrations i on (i.workspace_id,i.id)=(c.workspace_id,c.integration_id)
     where c.workspace_id=$1 and c.asset='messenger:'||$2 and c.kind='messenger'
       and c.archived_at is null and c.state='connected' and i.status='active'
       and g.ended_at is null and g.account=$2 and 'leads_retrieval'=any(a.granted)
     for share of c,a,g,i`,
    [workspace, page],
  );
  return rows[0];
}

export async function takeLeads(entries: MetaEntry[]) {
  const workspace = process.env.CRM_META_WORKSPACE_ID;
  if (!workspace) return;
  for (const entry of entries) {
    const items = (entry.changes ?? []).flatMap(({ field, value }) => {
      if (field !== 'leadgen') return [];
      const { data } = notice.safeParse(value);
      return data?.page_id === entry.id ? [data] : [];
    });
    if (!items.length) continue;
    await scoped('', workspace, async (tx) => {
      const channel = await access(tx, workspace, entry.id);
      if (!channel) return;
      for (const item of items)
        await enqueue(
          tx,
          workspace,
          'meta.lead',
          [channel.id, entry.id, item.form_id, item.leadgen_id].join(':'),
        );
    });
  }
}

export async function importLead({ workspace_id: workspace, subject }: Job) {
  if (workspace !== process.env.CRM_META_WORKSPACE_ID) return;
  const [channel, page, form, ref] = z.tuple([z.uuid(), id, id, id]).parse(subject.split(':'));
  const hex = createHash('sha256').update([workspace, page, ref].join(':')).digest('hex');
  const contact = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
  const held = await scoped('', workspace, async (tx) => {
    const found = await access(tx, workspace, page);
    if (found?.id !== channel) return;
    const known = await tx.query('select 1 from contacts where id=$1', [contact]);
    if (!known.rows.length) return found;
  });
  if (!held) return;
  const token = await open(`comments:${workspace}:${channel}`, held.secret);
  const answer = await fetch(`${metaGraph()}/${ref}?fields=id,form_id,field_data`, {
    headers: { authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!answer.ok) throw new Error('meta.lead.fetch.' + answer.status);
  const { data } = lead.safeParse(await answer.json().catch(() => null));
  if (!data || data.id !== ref || data.form_id !== form) throw new Error('meta.lead.invalid');
  const field = (name: string) =>
    data.field_data
      .find((item) => item.name === name)
      ?.values[0]?.replaceAll('\0', '')
      .trim() ?? '';
  const email = field('email').toLowerCase();
  const phone = field('phone_number');
  const name = field('full_name') || [field('first_name'), field('last_name')].join(' ').trim();
  await scoped('', workspace, async (tx) => {
    const current = await access(tx, workspace, page);
    if (current?.id !== channel) return;
    if (current.secret !== held.secret) throw new Error('meta.lead.renewed');
    const added = await tx.query(
      'insert into contacts (workspace_id,id,name) values ($1,$2,$3) on conflict do nothing returning id',
      [workspace, contact, (name || phone || email || 'Meta ' + ref).slice(0, 200)],
    );
    if (!added.rows.length) return;
    for (const [kind, value] of [
      ['email', email],
      ['phone', phone],
    ] as const) {
      if (value.length < 3 || value.length > 254) continue;
      await tx.query(
        'insert into contact_identities (workspace_id,id,contact_id,kind,value) values ($1,gen_random_uuid(),$2,$3,$4)',
        [workspace, contact, kind, value],
      );
    }
    const conversation = crypto.randomUUID();
    await tx.query(
      `insert into conversations (workspace_id,id,contact_id,channel,channel_id,person_key,team_id,imported)
       values ($1,$2,$3,'Meta Lead Ads',$4,$5,$6,true)`,
      [workspace, conversation, contact, channel, 'leadgen:' + ref, current.team_id],
    );
    await tx.query(
      `insert into tasks (workspace_id,id,conversation_id,due_at,note)
       values ($1,gen_random_uuid(),$2,now(),$3)`,
      [workspace, conversation, 'Meta Lead Ads · ' + form + ' · ' + ref],
    );
  });
}
