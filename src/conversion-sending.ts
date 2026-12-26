import { adsChoice } from './consent.ts';
import { accountOf, type Account } from './channel-account.ts';
import { Chatwoot, ChatwootError } from './chatwoot.ts';
import { chatwootServer } from './config.ts';
import type { Browser } from './connector.ts';
import {
  conversionIssue,
  type conversionReasons,
  forgetBrowser,
  identityOf,
  noteRefund,
  placeOf,
  type Settings,
  settingsOf,
} from './conversion-events.ts';
import { keyOf } from './conversions.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { openIssue, settleIssues } from './issues.ts';
import { attemptsAllowed, type Job } from './jobs.ts';
import {
  type Answer,
  type ConversionEvent,
  hashedEmail,
  hashedPhone,
  type Person,
  sendToMeta,
  valueOf,
} from './meta-conversions.ts';

type Reason = (typeof conversionReasons)[number];
const hour = 3_600_000;
/**
 * Meta refuses what is older than seven days. It drops a second event with the same name and number for 48 hours only,
 * so on the website a later report could count twice beside the Pixel. Both leave an hour to spare.
 */
const longest = { chat: 7 * 24 * hour - hour, website: 47 * hour };
/** Without its click, Meta can join a purchase to an advert only this long after it. */
const clickless = 7 * 24 * hour;

type Row = {
  id: string;
  ref: string;
  name: 'Purchase' | 'OrderReturned';
  event_id: string;
  place: 'chat' | 'website';
  state: string;
  occurred_at: Date;
  attempted_at: Date | null;
  dataset: string | null;
  amount: number;
  currency: string;
  provider: string;
  returned: boolean;
  contact: string;
  erased: boolean;
  integration: string | null;
  inbox: string | null;
  /** The person on the message server, whose number at Meta is kept there. */
  person: number | null;
  kind: string | null;
  page: string | null;
  linked: string | null;
  click: string | null;
  any_click: string | null;
  link_click: string | null;
  link_click_at: Date | null;
  visited: Date | null;
  browser: Browser | null;
};

/** Reads a sale with what may tell Meta whose it was. A visit counts when it came before the payment, for a return too. */
async function rowOf(tx: Transaction, id: string) {
  const touch = (what: string, where: string) =>
    `(select ${what} from touches t join conversations v on (v.workspace_id,v.id)=(t.workspace_id,t.conversation_id)
      where (v.workspace_id,v.contact_id)=(c.workspace_id,c.contact_id) and t.occurred_at<=o.settled_at and ${where}
      order by t.occurred_at desc,t.id limit 1)`;
  const { rows } = await tx.query<Row>(
    `select e.id,e.ref,e.name,e.event_id,e.place,e.state,e.occurred_at,e.attempted_at,e.dataset,e.amount::float8 amount,e.currency,
       o.provider_ref provider,o.refunded>=q.amount returned,c.contact_id contact,n.erased_at is not null erased,
       h.integration_id integration,h.external_id inbox,c.source_person::float8 person,coalesce(c.surface,h.kind) kind,
       split_part(h.asset,':',2) page,h.linked_id linked,
       ${touch('t.click_id', "t.click_kind='ctwa_clid' and v.channel_id=c.channel_id")} click,
       ${touch('t.click_id', "t.click_kind='ctwa_clid'")} any_click,
       ${touch('t.click_id', "t.click_kind='fbclid'")} link_click,
       ${touch('t.occurred_at', "t.click_kind='fbclid'")} link_click_at,
       ${touch('t.occurred_at', "t.medium='ad' and t.evidence='platform' and v.channel_id=c.channel_id")} visited,
       (select m.payload->'browser' from merchant_events m where m.workspace_id=e.workspace_id and m.payload->>'event'='payment'
          and m.payload->>'orderId'=o.provider_ref and m.payload ? 'browser' order by m.received_at desc limit 1) browser
     from conversion_events e join orders o on (o.workspace_id,o.ref)=(e.workspace_id,e.ref)
       join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
       join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
       join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
       left join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     where e.id=$1 for update of e`,
    [id],
  );
  return rows[0] as Row | undefined;
}

/** The email addresses and phone numbers of the customer, already unreadable. */
async function contactDetails(tx: Transaction, contact: string): Promise<Person> {
  const { rows } = await tx.query<{ kind: 'phone' | 'email'; value: string }>(
    'select kind,value from contact_identities where contact_id=$1 order by created_at,id limit 10',
    [contact],
  );
  const of = (kind: string) => rows.filter((one) => one.kind === kind).map(({ value }) => value);
  const [em, ph] = [of('email').map(hashedEmail), of('phone').map(hashedPhone)];
  return { ...(em.length && { em }), ...(ph.length && { ph }) };
}

/** Which question the message server has to answer first. */
type Ask = { inbox: string; person: number | null };
type Plan =
  | { skip: Reason }
  | { ask: Ask }
  | { channel: 'whatsapp' | 'messenger' | 'instagram' | null; event: ConversionEvent };

/** Everything that speaks against telling Meta about it, whatever the place. */
async function hindrance(tx: Transaction, row: Row, settings: Settings | undefined): Promise<Reason | null> {
  if (!settings?.on) return 'off';
  if (row.provider === `demo-${row.ref}`) return 'practice';
  if (row.place === 'website' && settings.website !== 'crm') return 'websiteSends';
  if (row.place === 'chat' && !settings.chat) return 'chatOff';
  if (row.erased) return 'erased';
  if (row.name === 'Purchase' && row.returned) return 'refunded';
  if (Date.now() - row.occurred_at.getTime() > longest[row.place]) return 'tooOld';
  const choice = await adsChoice(tx, row.contact);
  if (choice === 'opt-out' || row.browser?.adsConsent === false) return 'optedOut';
  if (settings.needs_consent && choice !== 'opt-in' && !row.browser?.adsConsent) return 'noConsent';
  return null;
}

/** `found` is the number at Meta that the message server gave. Undefined while nobody has asked for it. */
async function planFor(
  tx: Transaction,
  row: Row,
  settings: Settings | undefined,
  found: string | null | undefined,
): Promise<Plan> {
  const against = await hindrance(tx, row, settings);
  if (against) return { skip: against };
  const details = settings!.contact_details ? await contactDetails(tx, row.contact) : {};
  const about = {
    event_name: row.name,
    event_id: row.event_id,
    event_time: Math.floor(Math.min(row.occurred_at.getTime(), Date.now()) / 1000),
    custom_data: { currency: row.currency, value: valueOf(row.amount, row.currency) },
  };
  if (row.place === 'website') {
    const { browser } = row;
    if (!browser) return { skip: 'browserMissing' };
    const person: Person = {
      ...details,
      ...(row.any_click && { ctwa_clid: row.any_click }),
      ...(browser.ip && { client_ip_address: browser.ip }),
      ...(browser.fbp && { fbp: browser.fbp }),
    };
    const fbc = browser.fbc ?? (row.link_click && `fb.1.${row.link_click_at!.getTime()}.${row.link_click}`);
    if (fbc) person.fbc = fbc;
    // Meta takes no event that names a browser and nothing else.
    if (!Object.keys(person).length) return { skip: 'nothingToMatch' };
    return {
      channel: null,
      event: {
        ...about,
        action_source: 'website',
        event_source_url: browser.address,
        user_data: { ...person, client_user_agent: browser.userAgent },
      },
    };
  }
  const { kind } = row;
  if (kind !== 'whatsapp' && kind !== 'messenger' && kind !== 'instagram') return { skip: 'channelNotMeta' };
  if (!row.click && !row.visited) return { skip: 'noMetaVisit' };
  if (
    kind === 'whatsapp' &&
    !row.click &&
    (!(details.em || details.ph) || row.occurred_at.getTime() - row.visited!.getTime() > clickless)
  )
    return { skip: 'clickMissing' };
  const account = kind === 'instagram' ? (row.linked ?? row.page) : row.page;
  if (!row.inbox || (kind !== 'whatsapp' && !account)) return { skip: 'accountMissing' };
  if (found === undefined)
    return { ask: { inbox: row.inbox, person: kind === 'whatsapp' ? null : (row.person ?? -1) } };
  if (!found) return { skip: 'accountMissing' };
  const person: Person =
    kind === 'whatsapp'
      ? {
          whatsapp_business_account_id: found,
          ...(row.click ? { ctwa_clid: row.click } : details),
        }
      : kind === 'messenger'
        ? { page_id: account!, page_scoped_user_id: found }
        : { instagram_business_account_id: account!, ig_sid: found };
  return {
    channel: kind,
    event: { ...about, action_source: 'business_messaging', messaging_channel: kind, user_data: person },
  };
}

type Ready = { settings: Settings; event: ConversionEvent; before: Date | null; provider: string };

/** Ends without a word to Meta. When an earlier try may have arrived, that stays the thing to know. */
async function leave(tx: Transaction, row: Row, reason: Reason) {
  await tx.query(
    `update conversion_events set state=$2,reason=$3,settled_at=now() where id=$1`,
    row.attempted_at ? [row.id, 'unsure', 'unanswered'] : [row.id, 'skipped', reason],
  );
  // The owner may still send an open one, for which the browser is needed.
  if (row.place === 'website' && !row.attempted_at) await forgetBrowser(tx, { order: row.provider });
}

/** Decides with what is true at this moment, and marks the event before Meta is asked. */
async function prepare(tx: Transaction, id: string, found?: string | null): Promise<Ready | Ask | null> {
  const row = await rowOf(tx, id);
  if (!row || !['queued', 'sending'].includes(row.state)) return null;
  // The worker stopped in the middle. Meta counts a chat sale again when it hears of it twice, so a person looks.
  if (row.state === 'sending' && row.place === 'chat') {
    await leave(tx, row, 'unanswered');
    return null;
  }
  if (row.name === 'Purchase' && !row.attempted_at) {
    // Somebody may have found out meanwhile that the website took the money.
    const { rows } = await tx.query<Pick<Row, 'place' | 'event_id'>>(
      `update conversion_events e set place=${placeOf},event_id=${identityOf('e.id')} from orders o
       where e.id=$1 and (o.workspace_id,o.ref)=(e.workspace_id,e.ref) returning e.place,e.event_id`,
      [id],
    );
    Object.assign(row, rows[0]);
  }
  const settings = await settingsOf(tx);
  const plan = await planFor(tx, row, settings, found);
  if ('ask' in plan) return plan.ask;
  const moved = row.attempted_at && row.dataset !== settings?.dataset;
  if ('skip' in plan || moved) {
    await leave(tx, row, 'skip' in plan ? plan.skip : 'unanswered');
    return null;
  }
  await tx.query(
    `update conversion_events set state='sending',reason=null,channel=$2,dataset=$3,test=$4,matched=$5,attempted_at=now()
     where id=$1`,
    [id, plan.channel, settings!.dataset, !!settings!.test_code, Object.keys(plan.event.user_data).sort()],
  );
  return { settings: settings!, event: plan.event, before: row.attempted_at, provider: row.provider };
}

/** The WhatsApp business account behind a number, or the customer's number at Meta for this Page or account. */
async function lookUp(workspace: string, { inbox, person }: Ask) {
  let account: Account;
  try {
    account = await scoped('', workspace, (tx) => accountOf(tx, workspace));
  } catch (error) {
    if (error instanceof ClientError) return null;
    throw error;
  }
  const client = new Chatwoot(chatwootServer());
  try {
    if (person === null) {
      const inboxes = await client.inboxes(account.account, account.token);
      const id = inboxes.find((one) => String(one.id) === inbox)?.provider_config?.business_account_id;
      return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
    }
    if (person < 0) return null;
    return await client.addressIn(account.account, account.token, person, Number(inbox));
  } catch (error) {
    if (error instanceof ChatwootError && error.status === 404) return null;
    throw error;
  }
}

const giveUp = (workspace: string, id: string) =>
  scoped('', workspace, (tx) =>
    tx.query(
      "update conversion_events set state='failed',reason='unreachable',settled_at=now() where id=$1 and state='queued'",
      [id],
    ),
  );

export async function sendConversion({ workspace_id: workspace, subject: id, attempts }: Job) {
  const last = attempts >= attemptsAllowed;
  let ready = await scoped('', workspace, (tx) => prepare(tx, id));
  if (ready && 'inbox' in ready) {
    let found: string | null;
    try {
      found = await lookUp(workspace, ready);
    } catch (error) {
      if (!last) throw error;
      return void (await giveUp(workspace, id));
    }
    ready = await scoped('', workspace, (tx) => prepare(tx, id, found));
  }
  if (!ready || 'inbox' in ready) return;
  const { settings, event, before, provider } = ready;
  const answer = await sendToMeta(
    { dataset: settings.dataset, key: await keyOf(workspace, settings), test: settings.test_code },
    event,
  );
  await scoped('', workspace, (tx) => settle(tx, workspace, id, { answer, event, before, provider, last }));
  if (!answer.took && !last && again(answer, event)) throw new Error(`Meta: ${answer.why}`);
}

/** Meta drops a repeated website event by its name and number. It does not do so for one from a chat. */
const again = (answer: Extract<Answer, { took: false }>, { action_source }: ConversionEvent) =>
  answer.why === 'busy' || (answer.why === 'unknown' && action_source === 'website');

async function settle(
  tx: Transaction,
  workspace: string,
  id: string,
  {
    answer,
    event,
    before,
    provider,
    last,
  }: { answer: Answer; event: ConversionEvent; before: Date | null; provider: string; last: boolean },
) {
  const maybe = !answer.took && (answer.why === 'unknown' || !!before);
  const waits = !answer.took && !last && again(answer, event);
  const state = answer.took ? 'sent' : waits ? 'queued' : maybe ? 'unsure' : 'failed';
  const reason: Reason | null = answer.took ? null : maybe ? 'unanswered' : (answer.why as Reason);
  const { rows } = await tx.query<{ ref: string }>(
    `update conversion_events set state=$2,reason=$3,settled_at=case when $2<>'queued' then now() end,answer_code=$4,trace=$5,
       attempted_at=case when $6::boolean then attempted_at else $7::timestamptz end
     where id=$1 and state='sending' returning ref`,
    [
      ...[id, state, reason, answer.took ? null : answer.code, answer.trace],
      ...[answer.took || answer.why === 'unknown', before],
    ],
  );
  if (!rows[0]) return;
  if (answer.took) {
    await tx.query('update conversion_settings set failure=null where failure is not null');
    await settleIssues(tx, 'connection', conversionIssue, 'Working again');
    if (event.action_source === 'website') await forgetBrowser(tx, { order: provider });
    if (event.event_name === 'Purchase') await noteRefund(tx, workspace, rows[0].ref);
  } else if (answer.why === 'token' || answer.why === 'permission') {
    await tx.query('update conversion_settings set failure=$1', [answer.why]);
    await openIssue(tx, workspace, {
      kind: 'connection',
      subject: conversionIssue,
      code: 'conversionsRefused',
    });
  }
}

/** Runs once the browser of a payment can no longer be of use. */
export const forgetPayer = ({ workspace_id: workspace, subject }: Job) =>
  scoped('', workspace, async (tx) => void (await forgetBrowser(tx, { event: subject })));
