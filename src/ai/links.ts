import { origin, type Transaction } from '../db.ts';
import { inForce } from '../knowledge.ts';
import { homeOf } from '../places.ts';
import type { Evidence } from './evidence.ts';
import type { Finding } from './judge.ts';

/** Endings of an address that a phone opens although nobody typed https. Any word can follow a full stop, so the short ones need a path. */
const bare = String.raw`(?<![\p{L}\p{N}@./_-])(?:[a-z0-9-]+\.)+(?:(?:(?:com|net|org)(?:\.[a-z]{2})?|co\.[a-z]{2})(?![\p{L}\p{N}@-]|\.[\p{L}\p{N}])(?:/[^\s<>"]*)?|(?:io|ly|co|me|gl|gg|be|to|cc|ai|app|dev|biz|info|link|page|shop|site|store|online|[a-z]{2}\.[a-z]{2}|eg|sa|ae|kw|qa|om|bh|jo|lb|ma|tn|dz|iq|uk|us|de|fr|eu|tr|ru)/[^\s<>"]+)`;
const written = new RegExp(String.raw`\b(?:https?://|www\.)[^\s<>"]+|${bare}`, 'giu');
const ending = /[.,!?؟،؛;:)\]}*_»”"']+$/u;

/** The links in a text as they were written, without the full stop or bracket behind them. */
export const linksIn = (text: string) =>
  [...new Set([...text.matchAll(written)].map(([found]) => found.replace(ending, '')))].filter(Boolean);

/** One address however it was typed. What only measures a visit, and the place on the page, do not make it another. */
export function sameAddress(link: string) {
  const url = URL.parse(/^https?:/i.test(link) ? link : `https://${link}`);
  if (!url) return link.toLowerCase();
  for (const name of [...url.searchParams.keys()])
    if (/^(?:utm_\w+|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name);
  url.searchParams.sort();
  return `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;
}

type Known = {
  link: string;
  title: string;
  at: string;
  until: string | null;
  id: string;
  version: number | null;
  /** Null for an address that counted at that moment. */
  over: 'ended' | 'replaced' | null;
};
export type Addresses = {
  /** The approved list at that moment, and earlier versions of it. */
  listed: Known[];
  /** Everything else that staff may send in this chat: its payment pages, and links that the customer sent. */
  open: string[];
  /** Where our own pages for leaving a list begin. */
  leaving: string[];
};

/** Which links staff could send in this chat at `at`. Null while the business had approved none, since then no link is wrong. */
export async function addressesAt(
  tx: Transaction,
  conversation: string,
  at: string,
): Promise<Addresses | null> {
  const { rows: listed } = await tx.query<Known>(
    `select l.url "link",l.title,l.approved_at "at",l.valid_until "until",l.link_id id,l.version,
       case when ${inForce('l', '$1::timestamptz')} then null
         when l.valid_until<=$1 and (l.retired_at is null or l.valid_until<=l.retired_at) then 'ended' else 'replaced' end "over"
     from approved_links l where l.approved_at<=$1 and l.valid_from<=$1
     union all select t.link,t.name_en,t.changed_at,null,t.id,null,case when t.archived_at<=$1 then 'ended' end
       from agent_topics t where t.link is not null and t.created_at<=$1
     union all select x.link,v.name,v.seen_at,null,v.product_id,v.version,
         case when v.seen_at=max(v.seen_at) over (partition by v.product_id) then null else 'replaced' end
       from product_versions v cross join lateral unnest(array[v.link_en,v.link_ar]) x(link)
       where v.seen_at<=$1 and x.link is not null
     order by 3 desc`,
    [at],
  );
  if (!listed.length) return null;
  const { rows: said } = await tx.query<{ text: string }>(
    `select a.title||E'\\n'||a.body "text" from approved_answers a where ${inForce('a', '$2::timestamptz')}
     union all select text from messages where conversation_id=$1 and direction='incoming' and created_at<=$2
       and text ~* '(https?://|\\w\\.\\w)'
     union all select q.checkout_url from quotes q join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
       where p.conversation_id=$1 and q.checkout_url is not null`,
    [conversation, at],
  );
  const { rows: refs } = await tx.query<{ ref: string }>(
    `select o.ref from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id) where p.conversation_id=$1`,
    [conversation],
  );
  const homes = [...new Set([origin, await homeOf(tx)])];
  return {
    listed: listed.map((one) => ({
      ...one,
      at: new Date(one.at).toISOString(),
      until: one.until && new Date(one.until).toISOString(),
    })),
    open: [
      ...said.flatMap(({ text }) => linksIn(text)),
      ...homes.flatMap((home) => refs.map(({ ref }) => `${home}/pay/${ref}`)),
    ].map(sameAddress),
    leaving: homes.map((home) => sameAddress(`${home}/unsubscribe`)),
  };
}

const evidenceOf = ({ link, title, at, until, over, id, version }: Known, index: number): Evidence => ({
  id: `L${index + 1}`,
  kind: 'link',
  title,
  at,
  amounts: [],
  currency: null,
  usual: null,
  until,
  over,
  body: link,
  source: { id, ...(version !== null && { version }) },
});

/** Approved links that a reply carried, to show beside it. */
export const linksUsed = (text: string, { listed }: Addresses) => {
  const sent = linksIn(text).map(sameAddress);
  return listed.filter(({ link, over }) => !over && sent.includes(sameAddress(link))).map(evidenceOf);
};

/** Every link that was not approved when the reply left. An older version of an approved one names the one to send instead. */
export function checkLinks(text: string, { listed, open, leaving }: Addresses): Finding[] {
  const counted = new Set([
    ...listed.filter(({ over }) => !over).map(({ link }) => sameAddress(link)),
    ...open,
  ]);
  return linksIn(text).flatMap((link): Finding[] => {
    const address = sameAddress(link);
    if (counted.has(address) || leaving.some((page) => address.startsWith(`${page}/`))) return [];
    const old = listed.find((one) => one.over && sameAddress(one.link) === address);
    const now = old && listed.find((one) => !one.over && one.id === old.id);
    return [
      {
        category: 'link',
        excerpt: link,
        evidence: [old, now].flatMap((one, index) => (one ? [evidenceOf(one, index)] : [])),
        problem: null,
        correction: now?.link ?? null,
        confidence: old ? 'high' : 'medium',
        found_by: 'rule',
      },
    ];
  });
}
