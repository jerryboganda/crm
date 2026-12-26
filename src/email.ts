import { z } from 'zod';
import type { ChannelKind } from './channels.ts';
import type { WireMessage } from './chatwoot.ts';
import { chatwootPublic, chatwootServer } from './config.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';
import {
  letterHtml,
  mostCopies,
  readHtml,
  readPlain,
  splitQuoted,
  takePictures,
  withoutRe,
} from './email-text.ts';

/** What a message keeps besides its words when it is an email. Everything is left out that says nothing. */
export type MailFields = {
  subject?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  /** The letters that the sender's program repeated below the new words. */
  earlier?: string;
  /** Written by a program and not by a person. */
  auto?: true;
  /** It left, and later came back. */
  returned?: true;
  /** People in copy it did not reach. */
  missed?: string[];
};

export type Letter = {
  subject: string | null;
  from: string | null;
  to: string[];
  cc: string[];
  text: string;
  earlier: string | null;
  /** Pictures shown between the new words, as addresses on the message server. */
  pictures: string[];
  auto: boolean;
  /** The letters it answers, by the identifier each of them carries. */
  answers: string[];
};

const list = z.array(z.unknown()).nullish().catch(null);
const words = z.string().nullish().catch(null);
const content = z.looseObject({ full: words }).nullish().catch(null);
const letterShape = z.looseObject({
  subject: words,
  from: list,
  to: list,
  cc: list,
  in_reply_to: words,
  references: list,
  auto_reply: z.unknown(),
  text_content: content,
  html_content: content,
});

const mailbox = /^[^\s<>"'(),:;[\]\\]{1,64}@[^\s<>"'(),:;[\]\\@]{1,190}$/;
const addresses = (values: unknown) => [
  ...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => String(value).trim().toLowerCase())
      .filter((value) => mailbox.test(value)),
  ),
];
const bareId = (id: unknown) => String(id ?? '').replace(/[<>\s]/g, '');

/** Only files that the message server keeps itself. A picture from elsewhere would tell its owner who opened it. */
function own(address: string) {
  try {
    const { origin, pathname } = new URL(address);
    return (
      [chatwootServer(), chatwootPublic()].includes(origin) && pathname.startsWith('/rails/active_storage/')
    );
  } catch {
    return false;
  }
}

/** Reads a customer's email. The code shows what its sender saw, and the plain copy of it is cut into short lines. */
export function readLetter(message: WireMessage): Letter | null {
  const found = letterShape.safeParse(message.content_attributes?.email);
  if (message.message_type !== 'incoming' || !found.success) return null;
  const letter = found.data;
  const subject = readPlain(letter.subject ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  let { text, pictures } = readHtml(letter.html_content?.full ?? '', own);
  if (!text) {
    const plain = readPlain(letter.text_content?.full || message.content || '');
    // Without any code the server writes only its pictures as code.
    text = plain
      .split(/(<img src="[^"\s]+" alt="[^"]*" ?\/?>)/)
      .map((part, index) => {
        const source = index % 2 ? /src="([^"]+)"/.exec(part)![1] : '';
        return own(source) ? `\ue000${pictures.push(source) - 1}\ue001` : part;
      })
      .join('')
      .replace(/\[cid:[^\]\s]{1,200}\]/g, '');
  }
  const parted = splitQuoted(text, subject);
  const shown = takePictures(parted.fresh);
  const kept = [...new Set(shown.pictures.map((index) => pictures[index]).filter(Boolean))].slice(0, 10);
  const files = kept.length || message.attachments?.length;
  return {
    subject: subject || null,
    from: addresses(letter.from)[0] ?? null,
    to: addresses(letter.to).slice(0, 50),
    cc: addresses(letter.cc).slice(0, 50),
    text: shown.text || (files ? '' : subject),
    earlier: (parted.earlier && takePictures(parted.earlier).text) || null,
    pictures: kept,
    auto: letter.auto_reply === true,
    answers: [letter.in_reply_to, ...(letter.references ?? [])].map(bareId).filter(Boolean).slice(-50),
  };
}

const filled = (fields: Record<string, unknown>): MailFields | null => {
  const kept = Object.entries(fields).filter(([, value]) => (Array.isArray(value) ? value.length : value));
  return kept.length ? Object.fromEntries(kept) : null;
};
export const mailFields = ({ subject, from, to, cc, earlier }: Letter, auto: boolean) =>
  filled({ subject: withoutRe(subject ?? ''), from, to, cc, earlier, auto });
/** People whom staff copied on the message server's own screens. */
export const copiedOutside = ({ content_attributes: held }: WireMessage) =>
  filled({ cc: addresses(held?.cc_emails).slice(0, 50) });

const robot = /^(?:mailer-daemon|mail-daemon|mdaemon|postmaster|microsoftexchange[0-9a-f]+)@/;
const undelivered =
  /undeliver|status notification \(failure\)|(?:delivery|sending)[^.\n]{0,20}\bfail|returned (?:mail|to sender)|returning message to sender|failure notice|(?:could|can)(?:not| ?n['’]?t) be delivered|تعذر|لم يتم (?:تسليم|توصيل|إرسال)|غير قابل للتسليم|فشل (?:في )?(?:ال)?(?:تسليم|توصيل|إرسال)/i;
/** The mail server has not given up yet, so nothing has failed. */
const stillTrying = {
  subject: /\(delay\)|^(?:delivery|message|mail)? ?delayed|^warning:.*\bdelayed|^تأخ/i,
  text: /temporary problem|will (?:retry|keep trying)|still being retried|has not (?:yet )?been delivered/i,
};

/** A person can also write from the postmaster's address, so that one counts only when the letter says it is automatic. */
export const fromRobot = ({ from, auto }: Letter) =>
  robot.test(from ?? '') && (auto || !from!.startsWith('postmaster@'));
/** A code of refusal, which only a mail server gives. */
const refusal = /(?<![.\d])[45]\.\d{1,3}\.\d{1,3}(?![.\d])|(?:smtp|error|said|code)[^\n]{0,40}\b5[05]\d\b/i;
const comesBack = ({ from, subject, text, earlier, auto }: Letter) => {
  const about = subject ?? '';
  const opening = text.slice(0, 600);
  if (stillTrying.subject.test(about) || stillTrying.text.test(opening)) return false;
  if (robot.test(from ?? '')) return undelivered.test(`${about}\n${opening}`);
  // A courier writes about parcels in the same words, and a note of absence repeats them. Neither gives a code.
  return auto && undelivered.test(about) && refusal.test(`${text}\n${earlier ?? ''}`);
};

const nobody =
  /(?<![.\d])5\.1\.(?:[0-46]|10)(?![.\d])|(?<![.\d])5\.4\.1(?![.\d])|unknown (?:user|recipient|address)|(?:user|recipient|address|mailbox|account)[^.\n]{0,40}(?:unknown|not (?:be )?found|n['’]t be found|does(?: not|n['’]t) exist|unavailable|disabled|inactive|rejected)|(?:no such|invalid) (?:user|recipient|mailbox|address)|wasn['’]t found/i;
const noDomain =
  /(?<![.\d])5\.(?:1\.2|4\.4)(?![.\d])|\bdomain\b[^\n]{0,60}(?:not (?:be )?found|n['’]t be found|does(?: not|n['’]t) exist)|host not found|nxdomain/i;
const full =
  /(?<![.\d])[45]\.2\.2(?![.\d])|mailbox[^.\n]{0,30}\bfull|(?:over|exceeded)[^.\n]{0,20}quota|quota exceeded|out of (?:storage|space)|insufficient (?:system )?storage/i;
const tooBig =
  /(?<![.\d])5\.(?:3\.4|2\.3)(?![.\d])|too (?:large|big)|(?:message|size)[^.\n]{0,40}(?:size limit|exceeds)/i;
const limit =
  /(?<![.\d])5\.4\.5(?![.\d])|(?:sending|daily|rate)[^.\n]{0,40}(?:limit|quota)|too many (?:messages|emails)/i;
const blocked =
  /(?<![.\d])5\.7\.\d+(?![.\d])|\b554\b|spam|blocked|black ?list|block ?list|policy|reputation|denied|not accepted/i;
const signIn =
  /\b53[45]\b|(?<![.\d])5\.7\.(?:[89]|57|60|139)(?![.\d])|authenti|username and password|credentials|send ?as|sender address rejected|not allowed to send/i;
const noAnswer =
  /tim(?:ed ?|e)out|execution expired|connection (?:refused|reset|closed)|unreachable|end of file|getaddrinfo|\bssl\b|certificate/i;

type Cause = [name: string, form: RegExp];
/** Refusals of the business's own mail server come first where both read alike. */
const onSending: Cause[] = [
  ['mailLimit', limit],
  ['mailSignIn', signIn],
  ['mailNoAnswer', noAnswer],
  ['mailTooBig', tooBig],
  ['mailNobody', nobody],
  ['mailBlocked', blocked],
];
const onReturn: Cause[] = [
  ['mailLimit', limit],
  ['mailFull', full],
  ['mailTooBig', tooBig],
  ['mailDomain', noDomain],
  ['mailNobody', nobody],
  ['mailBlocked', blocked],
];
/** The reason in one of the few words a screen can explain. What the other server wrote never gets there. */
export const mailFailure = (detail: string, returned = false) =>
  (returned ? onReturn : onSending).find(([, form]) => form.test(detail))?.[0] ??
  (returned ? 'mailReturned' : 'refused');

const mentioned = (text: string) =>
  addresses(text.match(/[^\s<>"'(),:;[\]\\]+@[^\s<>"'(),:;[\]\\]+\w/g) ?? []);

/** Every address where this business gets its own mail. */
export const ownAddresses = async (tx: Transaction) =>
  (
    await tx.query<{ address: string }>(
      "select distinct lower(address) address from channels where kind='email' and address is not null",
    )
  ).rows.map(({ address }) => address);

/**
 * Takes a letter that says an earlier one did not arrive, and notes that on the one we sent. True when it did, so
 * nobody sees a customer called mail server. Reading the same letter again changes nothing.
 */
export async function recordReturn(
  tx: Transaction,
  channel: { id: string; kind: ChannelKind },
  chat: number,
  letter: Letter,
  at: Date,
) {
  if (!comesBack(letter)) return false;
  const whole = [letter.text, letter.earlier].filter(Boolean).join('\n');
  const home = await ownAddresses(tx);
  const named = mentioned(whole.slice(0, 1500)).filter((address) => !home.includes(address));
  const { rows } = await tx.query<{ id: string; email: MailFields | null; known: string[] }>(
    `select m.id,m.email,array(select lower(i.value) from contact_identities i
         where (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id) and i.kind='email') known
       from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
     where c.channel_id=$1 and m.direction='outgoing' and m.external_id is not null
       and m.created_at between $2::timestamptz-interval '14 days' and $2::timestamptz
       and (translate(m.source_id,'<>','')=any($3::text[]) or c.external_id=$4 or m.email->'cc' ?| $5::text[] or exists (select 1 from contact_identities i
         where (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id) and i.kind='email' and lower(i.value)=any($5::text[])))
     order by coalesce(translate(m.source_id,'<>','')=any($3::text[]),false) desc,c.external_id is not distinct from $4 desc,
       m.created_at desc,m.arrival desc limit 1 for no key update of m`,
    [channel.id, at.toISOString(), letter.answers, chat, named],
  );
  const sent = rows[0];
  if (!sent) return false;
  const copies = (sent.email?.cc ?? []).filter((address) => named.includes(address));
  if (copies.length)
    await tx.query(`update messages set email=email||jsonb_build_object('missed',$2::text[]) where id=$1`, [
      sent.id,
      [...new Set([...(sent.email?.missed ?? []), ...copies])],
    ]);
  if (!copies.length || sent.known.some((address) => named.includes(address)))
    await tx.query(
      `update messages set state='failed',failure=$2,email=coalesce(email,'{}')||'{"returned":true}'
       where id=$1 and state is distinct from 'failed'`,
      [sent.id, mailFailure(whole, true)],
    );
  return true;
}

/** What a screen shows about one email. */
export type ShownMail = {
  /** Named when somebody other than the customer wrote it. */
  from: string | null;
  /** Everybody else who got it. */
  others: string[];
  /** Named when it is not the subject of the whole chat. */
  subject: string | null;
  earlier: string | null;
  auto: boolean;
  returned: boolean;
  missed: string[];
};
export function shownMail(
  held: MailFields,
  { subject, known, home }: { subject: string | null; known: string[]; home: string[] },
): ShownMail {
  const plain = [...known, ...home, held.from];
  return {
    from: held.from && !known.includes(held.from) ? held.from : null,
    others: [...new Set([...(held.to ?? []), ...(held.cc ?? [])])].filter(
      (address) => !plain.includes(address),
    ),
    subject: held.subject && held.subject !== subject ? held.subject : null,
    earlier: held.earlier ?? null,
    auto: held.auto ?? false,
    returned: held.returned ?? false,
    missed: held.missed ?? [],
  };
}

/**
 * How the message server names the sender. Left to itself it puts its own user there, which is one and the same for
 * every business, so the name of the business stands there and the person signs below.
 */
export const senderIdentity = (business: string) => ({
  sender_name_type: 'professional',
  business_name: business,
});

/** What stands under every email. A business that wrote nothing for it gets its name there. */
const signature = 'coalesce(h.signature,w.sender_name,w.name)';

/** The letter one message becomes when it leaves, or null on a channel that is not email. */
export async function letterFor(tx: Transaction, message: string) {
  const { rows } = await tx.query<{
    text: string;
    email: MailFields | null;
    subject: string | null;
    known: boolean;
    business: string;
    signature: string;
    author: string | null;
  }>(
    `select m.text,m.email,c.subject,coalesce(w.sender_name,w.name) business,${signature} signature,
       exists (select 1 from messages i where i.conversation_id=c.id and i.direction='incoming' and i.email is not null) known,
       case when not m.by_ai then (select s.name from memberships s
         where (s.workspace_id,s.user_id)=(m.workspace_id,m.actor)) end author
     from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id) join workspaces w on w.id=m.workspace_id
     where m.id=$1 and h.kind='email'`,
    [message],
  );
  if (!rows[0]) return null;
  const { text, email, subject, known, business, author, signature: below } = rows[0];
  return {
    /** The message server leaves the code out when no words stand beside it, so a file alone brings the name along. */
    content: text || [author, below].filter(Boolean).join('\n'),
    cc: email?.cc ?? [],
    // The message server remembers the subject of a chat that began before this app kept it.
    subject: subject || known ? `Re: ${subject ?? business}` : null,
    html: letterHtml(text, author, below),
  };
}

/** Checks who gets a copy of a reply, and leaves out the customer and ourselves, who get it anyway. */
export async function copiesOf(tx: Transaction, conversation: string, wanted: string[]) {
  if (!wanted.length) return [];
  const { rows } = await tx.query<{ known: string[] }>(
    `select array(select lower(i.value) from contact_identities i
         where (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id) and i.kind='email') known
     from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     where c.id=$1 and h.kind='email'`,
    [conversation],
  );
  if (!rows[0]) throw new ClientError(409, 'copiesOnlyByEmail');
  const already = [...rows[0].known, ...(await ownAddresses(tx))];
  return [...new Set(wanted)].filter((address) => !already.includes(address));
}

/** What a reply by email starts from: who was in the customer's last letter, and what goes under it. */
export async function mailIn(tx: Transaction, conversation: string, known: string[], home: string[]) {
  const { rows } = await tx.query<{
    address: string | null;
    signature: string;
    last: MailFields | null;
    missed: string[];
  }>(
    `select h.address,${signature} signature,(select m.email from messages m where m.conversation_id=c.id
         and m.direction='incoming' and m.email is not null and not m.email ? 'auto'
         order by m.created_at desc,m.arrival desc limit 1) last,
       array(select a.address from messages m cross join jsonb_array_elements_text(m.email->'missed') a(address)
         where m.conversation_id=c.id and m.direction='outgoing' and m.email ? 'missed'
           and not exists (select 1 from messages i where i.conversation_id=c.id and i.direction='incoming'
             and i.email->>'from'=a.address and (i.created_at,i.arrival)>(m.created_at,m.arrival))) missed
     from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       join workspaces w on w.id=c.workspace_id where c.id=$1 and h.kind='email'`,
    [conversation],
  );
  if (!rows[0]) return null;
  const { address, signature: below, last, missed } = rows[0];
  const people = [last?.from, ...(last?.to ?? []), ...(last?.cc ?? [])].filter((one) => one !== undefined);
  // A copy that came back would come back again, so nobody is offered that address until it has written itself.
  const others = [...new Set(people)].filter((one) => ![...known, ...home, ...missed].includes(one));
  return {
    address,
    signature: below,
    /** Everybody the customer wrote to besides us, and whom a copy can reach. A reply goes to them too unless somebody takes them out. */
    copies: others.slice(0, mostCopies),
    /** The last letter went to more people than one reply can. */
    more: others.length > mostCopies,
  };
}
