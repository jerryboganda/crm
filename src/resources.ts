import { z } from 'zod';
import { valuesOf } from './custom-fields.ts';
import type { Transaction } from './db.ts';
import { labelNames } from './labels.ts';

/** What a business's own programs can read, in one shape for the API and for the messages sent to them. */
const shapes = {
  contact: {
    from: 'contacts x',
    id: 'x.id',
    at: 'x.created_at',
    fields: `x.id,x.name,
      array(select value from contact_identities i where i.contact_id=x.id and i.kind='phone' order by value) phones,
      array(select value from contact_identities i where i.contact_id=x.id and i.kind='email' order by value) emails,
      x.country,x.language,x.time_zone "timeZone",x.interests,${labelNames('x')} labels,${valuesOf('x')} fields,
      ${valuesOf('x')}->>'profession' profession,
      (select e.status from conversation_consent_events e join conversations c on c.id=e.conversation_id
        where c.contact_id=x.id and e.purpose='marketing'
        order by e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc limit 1) marketing,
      x.erased_at is not null erased,x.merged_into "mergedInto",x.created_at "createdAt",
      greatest(x.updated_at,(select max(greatest(h.applied_at,h.removed_at)) from contact_labels h
        where h.contact_id=x.id)) "updatedAt"`,
  },
  conversation: {
    from: `conversations x left join teams t on t.id=x.team_id and t.archived_at is null left join memberships s on s.user_id=x.assignee`,
    id: 'x.id',
    at: 'x.created_at',
    fields: `x.id,x.contact_id contact,x.channel,t.name team,s.name assignee,x.priority,x.waiting_since "waitingSince",
      x.first_reply_at "firstReplyAt",x.last_message_at "lastMessageAt",x.resolved_at "resolvedAt",x.created_at "createdAt"`,
  },
  opportunity: {
    from: 'opportunities x join conversations c on c.id=x.conversation_id join sales_stages s on s.id=x.stage_id',
    id: 'x.id',
    at: 'x.created_at',
    fields: `x.id,x.conversation_id conversation,c.contact_id contact,x.name,x.stage,
      json_build_object('en',s.name_en,'ar',s.name_ar) "stageName",x.lost_reason "lostReason",
      x.created_at "createdAt"`,
  },
  order: {
    from: `orders x join quotes q on q.id=x.quote_id join opportunities p on p.id=q.opportunity_id
      join conversations c on c.id=p.conversation_id`,
    id: 'x.ref',
    at: 'q.created_at',
    fields: `x.ref id,p.id opportunity,c.contact_id contact,x.status,q.name,q.kind,q.amount,q.currency,x.refunded,
      (select coalesce(json_agg(json_build_object('sku',l.sku,'name',l.name,'quantity',l.quantity,'unitAmount',l.unit_amount)
        order by l.position),'[]') from quote_lines l where l.quote_id=q.id) lines,
      x.settled_at "paidAt",x.fulfilled_at "activeAt",x.access_until "accessUntil",x.dispatched_at "dispatchedAt",
      q.created_at "createdAt"`,
  },
  product: {
    from: 'products x',
    id: 'x.sku',
    at: null,
    fields: `x.sku id,x.name,x.amount,x.currency,x.stock,x.active,x.source_id is not null "managedOnSite",
      x.price_until "priceUntil",(select coalesce(json_object_agg(a.key,x.attributes->a.id::text order by a.position,a.id),'{}')
        from product_attributes a where a.archived_at is null and x.attributes ? a.id::text) attributes,
      x.valid_for "validFor",json_build_object('en',x.link_en,'ar',x.link_ar) links,x.updated_at "updatedAt"`,
  },
} as const;
export type Resource = keyof typeof shapes;

/** Row security keeps this to one business. The caller has already opened that business. */
export async function readOne(tx: Transaction, resource: Resource, id: string) {
  const { from, id: key, fields } = shapes[resource];
  return (
    await tx.query<Record<string, unknown>>(`select ${fields} from ${from} where ${key}::text=$1`, [id])
  ).rows[0];
}

const place = z.tuple([z.string().max(64), z.string().max(200)]);
export const pageOf = z.object({
  after: z
    .base64url()
    .max(400)
    .transform((text, context) => {
      try {
        return place.parse(JSON.parse(Buffer.from(text, 'base64url').toString()));
      } catch {
        context.addIssue({ code: 'custom', message: 'cursor' });
        return z.NEVER;
      }
    })
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Oldest first, so a program that reads to the end and keeps its place misses nothing added later. */
export async function readPage(
  tx: Transaction,
  resource: Resource,
  { after, limit }: z.infer<typeof pageOf>,
) {
  const { from, id, at, fields } = shapes[resource];
  const moment = at ? `${at}::text` : `''`;
  const { rows } = await tx.query<{ place: [string, string] }>(
    `select ${fields},json_build_array(${moment},${id}::text) place from ${from}
     where $1::text is null or ${at ? `(${at},${id}::text)>($1::timestamptz,$2)` : `${id}>$2`}
     order by ${at ? `${at},` : ''}${id}::text limit $3`,
    [after ? after[0] : null, after?.[1] ?? null, limit + 1],
  );
  const more = rows.length > limit;
  const shown = rows.slice(0, limit);
  return {
    data: shown.map(({ place: _, ...row }) => row),
    next: more ? Buffer.from(JSON.stringify(shown.at(-1)!.place)).toString('base64url') : null,
  };
}
