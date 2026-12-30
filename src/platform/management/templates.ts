import { z } from 'zod';
import { audit, membership } from '../../access.ts';
import { act as answer } from '../../ai/answers.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { stages as stageKinds, viewFilters } from '../../inbox.ts';
import { save as saveReminder } from '../../reminder-settings.ts';
import { add as addReply } from '../../saved-replies.ts';
import { change as changeStage, listStages } from '../../stages.ts';
import { note } from './audit.ts';
import { asOperator, conflict, missing } from './common.ts';
import { templateParts } from './lists.ts';

export { templateParts };

type Part = (typeof templateParts)[number];

const openStage = ['New', 'Interested', 'Offer sent', 'Awaiting payment'];
const text = (most: number) => z.string().min(1).max(most);
export const contentShape = z
  .object({
    stages: z
      .array(
        z
          .object({
            kind: z.enum(stageKinds),
            en: text(60),
            ar: text(60),
            nextEn: z.string().max(200).nullable(),
            nextAr: z.string().max(200).nullable(),
          })
          .strict(),
      )
      .max(24),
    replies: z
      .array(z.object({ title: text(100), body: text(4000), language: z.enum(['en', 'ar']) }).strict())
      .max(100),
    answers: z
      .array(
        z
          .object({
            kind: z.enum(['faq', 'package', 'policy']),
            title: text(200),
            body: text(4000),
            language: z.enum(['en', 'ar', 'both']),
            keywords: z.array(text(60)).max(20),
          })
          .strict(),
      )
      .max(100),
    reminders: z
      .array(
        z
          .object({
            name: text(60),
            trigger: z.enum(['access-end', 'unpaid']),
            untilPaid: z.boolean(),
            steps: z
              .array(
                z
                  .object({
                    days: z.number().int(),
                    at: z.string(),
                    acts: z.enum(['send', 'task']),
                    en: text(1000),
                    ar: text(1000),
                  })
                  .strict(),
              )
              .min(1)
              .max(10),
          })
          .strict(),
      )
      .max(10),
    views: z.array(z.object({ name: text(80), filters: viewFilters }).strict()).max(20),
  })
  .strict();
export type Content = z.infer<typeof contentShape>;

export type Template = { id: string; name: string; version: number; content: Content; updatedAt: string };

export const templateShape = z
  .object({
    /** Empty for a new one. */
    id: uuid.nullable(),
    name: z.string().trim().min(1).max(80),
    /** The business whose setup is copied. Only settings are read, never a customer or a conversation. */
    business: uuid,
    parts: z.array(z.enum(templateParts)).min(1),
  })
  .strict();

/** The setup of one business, as configuration. What points at its own people, channels or records stays behind. */
async function copy(tx: Transaction, parts: Part[]): Promise<Content> {
  const want = (part: Part) => parts.includes(part);
  const rows = async <T>(sql: string) => (await tx.query<T>(sql)).rows;
  const own = (value: unknown) => typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);
  const views = want('views')
    ? await rows<Content['views'][number]>(
        'select name,filters from saved_views where shared order by lower(name),id limit 20',
      )
    : [];
  return contentShape.parse({
    stages: want('stages')
      ? (await listStages(tx))
          .filter((stage) => !stage.hidden)
          .map(({ kind, en, ar, nextEn, nextAr }) => ({ kind, en, ar, nextEn, nextAr }))
      : [],
    replies: want('replies')
      ? await rows(
          'select title,body,language from saved_replies where archived_at is null order by lower(title),id limit 100',
        )
      : [],
    answers: want('answers')
      ? await rows(
          `select kind,title,body,language,keywords from approved_answers
           where retired_at is null and valid_from<=now() and (valid_until is null or valid_until>now())
           order by kind,lower(title),id limit 100`,
        )
      : [],
    reminders: want('reminders')
      ? await rows(
          `select r.name,r.trigger,r.until_paid "untilPaid",(select json_agg(json_build_object('days',s.days,
             'at',to_char(s.at,'HH24:MI'),'acts',s.acts,'en',s.text_en,'ar',s.text_ar) order by s.days,s.at,s.id)
             from reminder_steps s where s.rule_id=r.id and s.removed_at is null) steps
           from reminder_rules r where r.removed_at is null and r.trigger<>'date'
             and exists (select 1 from reminder_steps s where s.rule_id=r.id and s.removed_at is null)
           order by r.created_at,r.id limit 10`,
        )
      : [],
    views: views
      .map(({ name, filters }) => ({
        name,
        filters: Object.fromEntries(Object.entries(filters).filter(([, value]) => own(value))),
      }))
      .filter(({ filters }) => Object.keys(filters).length),
  });
}

export async function saveTemplate(operator: string, wanted: z.infer<typeof templateShape>) {
  // A business with an owner of its own is copied from only while that owner lets the operator in.
  const { rows: may } = await asOperator(operator, (tx) =>
    tx.query<{ may: boolean }>('select platform_may_copy($1,$2) may', [wanted.business, operator]),
  );
  if (!may[0].may) throw conflict('supportNeeded');
  const content = await asOperator(operator, (tx) => copy(tx, wanted.parts), wanted.business);
  return asOperator(operator, async (tx) => {
    const { rows } = wanted.id
      ? await tx.query<{ id: string }>(
          `update platform_templates set name=$2,content=$3,version=version+1,updated_by=$4,updated_at=now()
           where id=$1 and removed_at is null returning id`,
          [wanted.id, wanted.name, JSON.stringify(content), operator],
        )
      : await tx.query<{ id: string }>(
          'insert into platform_templates (name,content,updated_by) values ($1,$2,$3) returning id',
          [wanted.name, JSON.stringify(content), operator],
        );
    if (!rows.length) throw missing();
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'template.saved',
      outcome: 'succeeded',
      business: wanted.business,
      after: { template: rows[0].id, parts: wanted.parts },
    });
    return { id: rows[0].id };
  });
}

export const listTemplates = async (tx: Transaction) =>
  (
    await tx.query<Template>(
      `select id,name,version,content,updated_at "updatedAt" from platform_templates where removed_at is null
         order by lower(name),id`,
    )
  ).rows;

export async function removeTemplate(tx: Transaction, operator: string, id: string) {
  await tx.query('update platform_templates set removed_at=now() where id=$1', [id]);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'template.removed',
    outcome: 'succeeded',
    after: { template: id },
  });
}

/** Puts the template before a business's owner. Nothing changes until the owner takes it. */
export async function offerTemplate(operator: string, id: string, business: string) {
  return asOperator(
    operator,
    async (tx) => {
      const { rows } = await tx.query<Template>(
        'select name,content from platform_templates where id=$1 and removed_at is null',
        [id],
      );
      if (!rows[0]) throw missing();
      const found = await tx.query('select 1 from workspaces where id=$1', [business]);
      if (!found.rows.length) throw missing();
      await tx.query(
        'update template_offers set dismissed_at=now() where reviewed_at is null and dismissed_at is null and name=$1',
        [rows[0].name],
      );
      await tx.query(
        'insert into template_offers (workspace_id,name,content,offered_by) values ($1,$2,$3,$4)',
        [business, rows[0].name, JSON.stringify(rows[0].content), operator],
      );
      await note(tx, {
        actor: { id: operator, kind: 'operator' },
        action: 'template.offered',
        outcome: 'succeeded',
        business,
        after: { template: id },
      });
      return { offered: true };
    },
    business,
  );
}

export type Offer = {
  id: string;
  name: string;
  content: Content;
  offeredAt: string;
  reviewedAt: string | null;
};

async function ownerOnly(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
}

export const starterAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('take'), offer: uuid, parts: z.array(z.enum(templateParts)).min(1) }).strict(),
  z.object({ action: z.literal('dismiss'), offer: uuid }).strict(),
]);

/** Adds what the owner chose. What is there already stays, and reminders arrive switched off. */
async function take(tx: Transaction, workspace: string, actor: string, content: Content, parts: Part[]) {
  const added: Record<string, number> = {};
  const count = (part: string) => (added[part] = (added[part] ?? 0) + 1);
  const skip = async (work: () => Promise<unknown>, part: string) => {
    // One item that no longer fits, such as a name in use, does not keep the others out.
    await tx.query('savepoint item');
    try {
      await work();
      count(part);
      await tx.query('release savepoint item');
    } catch (error) {
      await tx.query('rollback to savepoint item');
      if (!(error instanceof ClientError)) throw error;
    }
  };
  if (parts.includes('stages')) {
    const used = new Set<string>();
    for (const wanted of content.stages) {
      const now = await listStages(tx);
      const same = now.find((stage) => stage.kind === wanted.kind && !stage.hidden && !used.has(stage.id));
      const words = { en: wanted.en, ar: wanted.ar, nextEn: wanted.nextEn, nextAr: wanted.nextAr };
      if (same) {
        used.add(same.id);
        await skip(
          () => changeStage(tx, workspace, actor, { action: 'save', id: same.id, ...words }),
          'stages',
        );
      } else if (openStage.includes(wanted.kind))
        await skip(
          () =>
            changeStage(tx, workspace, actor, {
              action: 'add',
              kind: wanted.kind as 'New',
              ...words,
            }),
          'stages',
        );
    }
  }
  if (parts.includes('replies'))
    for (const reply of content.replies) {
      const { rows } = await tx.query(
        'select 1 from saved_replies where lower(title)=lower($1) and language=$2 and archived_at is null',
        [reply.title, reply.language],
      );
      if (!rows.length) await skip(() => addReply(tx, workspace, reply), 'replies');
    }
  if (parts.includes('answers'))
    for (const known of content.answers) {
      const { rows } = await tx.query(
        'select 1 from approved_answers where lower(title)=lower($1) and retired_at is null',
        [known.title],
      );
      if (!rows.length)
        await skip(
          () =>
            answer(tx, workspace, actor, {
              action: 'save',
              ...known,
              product: null,
              source: null,
              validFrom: null,
              validUntil: null,
            }),
          'answers',
        );
    }
  if (parts.includes('reminders'))
    for (const rule of content.reminders) {
      const { rows } = await tx.query(
        'select 1 from reminder_rules where lower(name)=lower($1) and removed_at is null',
        [rule.name],
      );
      if (!rows.length)
        await skip(
          () =>
            saveReminder(tx, workspace, actor, {
              action: 'save',
              name: rule.name,
              trigger: rule.trigger,
              field: null,
              untilPaid: rule.untilPaid,
              channels: [],
              steps: rule.steps.map((step) => ({ ...step, templates: {} })),
              on: false,
            }),
          'reminders',
        );
    }
  if (parts.includes('views'))
    for (const view of content.views) {
      const { rows } = await tx.query('select 1 from saved_views where lower(name)=lower($1) and shared', [
        view.name,
      ]);
      if (rows.length) continue;
      await tx.query(
        'insert into saved_views (workspace_id,id,owner_id,name,filters,shared) values ($1,$2,$3,$4,$5,true)',
        [workspace, crypto.randomUUID(), actor, view.name, view.filters],
      );
      count('views');
    }
  return added;
}

/** What has been offered to this business, and what the owner does with it. */
export function starters(actor: string, workspace: string, action?: z.infer<typeof starterAction>) {
  uuid.parse(workspace);
  return scoped(actor, workspace, async (tx) => {
    await ownerOnly(tx, workspace, actor);
    let added: Record<string, number> | null = null;
    if (action) {
      const { rows } = await tx.query<{ content: Content }>(
        'select content from template_offers where id=$1 and reviewed_at is null and dismissed_at is null for update',
        [action.offer],
      );
      if (!rows[0]) throw conflict('changed');
      if (action.action === 'take') {
        added = await take(tx, workspace, actor, contentShape.parse(rows[0].content), action.parts);
        await tx.query('update template_offers set reviewed_by=$2,reviewed_at=now() where id=$1', [
          action.offer,
          actor,
        ]);
      } else await tx.query('update template_offers set dismissed_at=now() where id=$1', [action.offer]);
      await audit(tx, workspace, actor, `starter.${action.action}`, action.offer);
    }
    const { rows: offers } = await tx.query<Offer>(
      `select id,name,content,offered_at "offeredAt",reviewed_at "reviewedAt" from template_offers
         where dismissed_at is null order by offered_at desc limit 20`,
    );
    return { offers, added };
  });
}
