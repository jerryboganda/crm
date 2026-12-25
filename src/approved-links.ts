import { z } from 'zod';
import { audit, leadsAll, membership, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import {
  approval,
  type Approved,
  approvedFields,
  endVersion,
  inForce,
  listed,
  productField,
  requireOrder,
  requireProducts,
  requireSpace,
  retire,
  takeTurn,
  words,
  writtenIn,
} from './knowledge.ts';

/** A test that finds the right level, the place to open an account, or anything else worth sending. */
export const linkPurposes = ['level', 'account', 'other'] as const;
export type LinkPurpose = (typeof linkPurposes)[number];

export const linkAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    /** Left out for a new link. */
    link: uuid.optional(),
    purpose: z.enum(linkPurposes),
    title: words(200),
    url: z
      .httpUrl()
      .max(500)
      .startsWith('https://')
      .refine((value) => !new URL(value).username && !new URL(value).password),
    /** What the customer needs before it works, such as an email address to open an account. */
    needs: words(1000).nullable().default(null),
    product: productField,
    ...approval,
  }),
  z.object({ action: z.literal('retire'), link: uuid }),
]);
type LinkAction = z.infer<typeof linkAction>;

export type ApprovedLink = Approved & {
  link_id: string;
  purpose: LinkPurpose;
  title: string;
  url: string;
  needs: string | null;
  product_id: string | null;
  product: string | null;
};
export type LinkList = { links: ApprovedLink[]; mayEdit: boolean };
const most = 100;

export function approvedLinks(actor: string, workspace: string, action?: LinkAction): Promise<LinkList> {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      const mayEdit = leadsAll(member);
      if (!worksInbox(member.role) || (action && !mayEdit)) throw new ClientError(403, 'denied');
      if (action) await act(tx, workspace, actor, action);
      const { rows } = await tx.query<ApprovedLink>(
        `select ${approvedFields('l', 'm')},l.link_id,l.purpose,l.title,l.url,l.needs,l.product_id,p.name product
         from approved_links l join memberships m on (m.workspace_id,m.user_id)=(l.workspace_id,l.approved_by)
           left join products p on (p.workspace_id,p.id)=(l.workspace_id,l.product_id)
         where ${listed('l')} order by lower(l.title),l.link_id,l.version`,
      );
      return { links: rows, mayEdit };
    },
    action ? `links.${action.action}` : 'links.view',
  );
}

async function act(tx: Transaction, workspace: string, actor: string, action: LinkAction) {
  await takeTurn(tx, workspace);
  if (action.action === 'retire') {
    await retire(tx, 'approved_links', action.link);
    await requireOnlyOne(tx, action.link);
    return audit(tx, workspace, actor, 'link.retired', action.link);
  }
  requireOrder(action);
  if (action.product) await requireProducts(tx, [action.product]);
  const { link = crypto.randomUUID() } = action;
  const version = action.link ? await endVersion(tx, 'approved_links', action.link, action.validFrom) : 1;
  await requireSpace(tx, 'approved_links', most, 'linkLimit');
  const id = crypto.randomUUID();
  await tx.query(
    `insert into approved_links (workspace_id,id,link_id,version,purpose,title,url,needs,product_id,language,source,
       valid_from,valid_until,approved_by,approved_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,coalesce($12,clock_timestamp()),$13,$14,clock_timestamp())`,
    [
      workspace,
      id,
      link,
      version,
      action.purpose,
      action.title,
      action.url,
      action.needs,
      action.product,
      action.language ?? writtenIn(action.title),
      action.source,
      action.validFrom,
      action.validUntil,
      actor,
    ],
  );
  await requireOnlyOne(tx, link);
  await audit(tx, workspace, actor, 'link.approved', id, { after: { version } });
}

/** With two addresses for one purpose at one time, nobody could say which of them a customer should get. */
async function requireOnlyOne(tx: Transaction, link: string) {
  const { rows } = await tx.query(
    `select 1 from approved_links l join approved_links o on o.link_id<>l.link_id and o.purpose=l.purpose
         and o.product_id is not distinct from l.product_id
         and (o.language=l.language or 'both' in (o.language,l.language))
         and least(coalesce(o.valid_until,'infinity'),coalesce(o.retired_at,'infinity'))>greatest(l.valid_from,clock_timestamp())
         and o.valid_from<coalesce(l.valid_until,'infinity')
       where l.link_id=$1 and l.retired_at is null and l.purpose<>'other'`,
    [link],
  );
  if (rows.length) throw new ClientError(409, 'linkTaken');
}

export type KnownLink = Omit<ApprovedLink, 'approved_by' | 'link_id' | 'product' | 'retired_at'>;
/** The links that count now for customers who write in one language. */
export const linksNow = async (tx: Transaction, language: 'en' | 'ar') =>
  (
    await tx.query<KnownLink>(
      `select l.id,l.version,l.purpose,l.title,l.url,l.needs,l.product_id,l.language,l.source,l.valid_from,l.valid_until,
         l.approved_at from approved_links l where ${inForce('l')} and l.language in ($1,'both')
       order by l.language='both',l.approved_at desc,l.id`,
      [language],
    )
  ).rows;

const addresses = (text: string) =>
  [...text.matchAll(/https:\/\/[^\s<>"]+/g)].flatMap(([found]) => [
    found,
    found.replace(/[.,!?؟،؛;:)\]]+$/, ''),
  ]);

/** Whether a text carries a link that this business approved once and that no longer counts, for a topic either. */
export async function carriesOldLink(tx: Transaction, text: string) {
  const written = addresses(text);
  if (!written.length) return false;
  const { rows } = await tx.query(
    `select 1 from approved_links l where l.url=any($1::text[])
       and not exists (select 1 from agent_topics t where t.link=l.url and t.archived_at is null)
     group by l.url having not bool_or(${inForce('l')}) limit 1`,
    [written],
  );
  return rows.length > 0;
}
