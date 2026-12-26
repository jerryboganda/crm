import { z } from 'zod';
import { quietUntil } from './calendar.mjs';
import { inCase } from './case-hold.ts';
import type { ChannelKind } from './channels.ts';
import { spendingStops } from './charges/tally.ts';
import { asksToBuy, underReview } from './claims.ts';
import type { Transaction } from './db.ts';
import { canSend, replyHours } from './outbox.ts';
import {
  type Field,
  type Language,
  leaveLine,
  type OutreachKind,
  priced,
  properName,
  render,
  spokenDate,
  stopLine,
  taskNotes,
  type Values,
} from './outreach-text.ts';
import { homeOf } from './places.ts';
import { driftOf, paidSince } from './reminder-rules.ts';
import { fillTemplate, findTemplate, plannedTemplate, suits, type TemplateUse } from './templates.ts';
import { planStops } from './platform/usage.ts';
import { leaveLinks } from './unsubscribe.ts';
import { byMachine, oneAddress } from './trail.ts';

const time = z.iso.time({ precision: -1 });
export const policySchema = z
  .object({
    quietFrom: time,
    quietTo: time,
    perDay: z.number().int().min(1).max(5),
    perWeek: z.number().int().min(1).max(14),
    perDeal: z.number().int().min(1).max(3),
    /** `wroteFirst` also covers customers who opened the chat themselves and have not asked to be left alone. */
    consent: z.enum(['recorded', 'wroteFirst']),
  })
  .strict()
  .refine(({ perDay, perWeek }) => perDay <= perWeek);
export type Policy = z.infer<typeof policySchema>;

export type TemplateChoice = { name: string; values: Record<string, Field> };
export type Workflow = {
  enabled_at: string | Date | null;
  delay_minutes: number;
  acts: 'send' | 'task';
  channels: string[];
  text_en: string | null;
  text_ar: string | null;
  templates: Partial<Record<Language, TemplateChoice>>;
};
export type Plan = {
  id: string | null;
  workflow: OutreachKind;
  /** Which broadcast this belongs to, and whether it goes to one person as a test. */
  broadcast_id?: string | null;
  test?: boolean;
  conversation_id: string;
  opportunity_id: string | null;
  ref: string | null;
  anchor: string;
  text: string | null;
  template: TemplateUse | null;
  first_due_at: Date;
  /** The step of a rule that planned it, and the day that rule counts from. */
  step_id?: string | null;
  day?: string | null;
  /** The message in which the customer agreed to this one. It is the permission to send it. */
  agreed_message_id?: string | null;
  purpose?: string | null;
};
export type Verdict =
  | { do: 'send'; text: string; template: TemplateUse | null; live: boolean }
  | { do: 'wait'; reason: string; until: Date }
  | { do: 'stop'; reason: string }
  | { do: 'task'; reason: string };

/** Something planned for Monday makes no sense on Friday, however good the reason for the delay was. */
const staleDays = 3;
/** One that speaks of a date is wrong much sooner. */
const staleRuleDays = 1;
const surveyEveryDays = 30;
const impliedDays = 7;
/** A message needs a moment to travel, so the last minutes of the reply window are not used. */
const windowMargin = 120_000;
const stageFor: Partial<Record<Plan['workflow'], string>> = {
  interested: 'Interested',
  'offer-sent': 'Offer sent',
  'awaiting-payment': 'Awaiting payment',
  'abandoned-checkout': 'Awaiting payment',
};
const minutes = (clock: Date, count: number) => new Date(clock.getTime() + count * 60_000);
const stop = (reason: string): Verdict => ({ do: 'stop', reason });
/** What cannot go is left to a person. Staff who are only planning it are refused instead, while they can still change it. */
const missing = ({ id, workflow }: Plan, reason: string): Verdict =>
  id || !['manual', 'agreed'].includes(workflow) ? { do: 'task', reason } : stop(reason);

type Facts = {
  contact_id: string;
  channel_id: string | null;
  kind: ChannelKind | null;
  live: boolean;
  resolved: boolean;
  held: boolean;
  language: Language;
  business: string;
  customer: string;
  /** The customer's own, or the business's while nobody has said where the customer lives. */
  time_zone: string;
  policy: Policy;
  stage: string | null;
  last_in: Date | null;
  answered: boolean;
  staff_wrote: boolean;
  /** Someone was given the chat after this was planned. */
  handed: boolean;
  opted_out: boolean;
  /** A clear yes to offers and news, on this channel. Following up one sale needs less. */
  opted_in: boolean;
  paused: boolean;
  in_review: boolean;
  /** Something is wrong for this customer, in this chat or another. */
  in_case: boolean;
  workspace_id: string;
  /** Its own message already stands in the chat and in the count. */
  counted: boolean;
  offer: string | null;
  amount: number | null;
  currency: string | null;
  offer_open: boolean | null;
  order_status: string | null;
  opened: boolean;
  deal_sent: number;
  surveyed: boolean;
  day_count: number;
  day_first: Date | null;
  week_count: number;
  week_first: Date | null;
  /** The customer paid for something since this was planned. */
  paid_since: boolean;
  /** Another time was agreed with this customer and has not come yet. */
  agreed: boolean;
  settings: Workflow | null;
};

async function factsOf(tx: Transaction, plan: Plan, clock: Date) {
  const { rows } = await tx.query<Facts>(
    `with own as (select id from conversations where contact_id=(select contact_id from conversations where id=$1)),
       sent as (select o.workflow,o.settled_at,coalesce(o.opportunity_id,o.conversation_id) about from outreach o
         where o.conversation_id in (select id from own) and o.state='sent' and o.id is distinct from $6::uuid and not o.test),
       choice as (select distinct on (conversation_id,purpose) conversation_id,purpose,status,verified_at from conversation_consent_events
         where conversation_id in (select id from own)
         order by conversation_id,purpose,verified_at desc,(status='opt-out') desc,recorded_at desc,id desc)
     select c.workspace_id,c.contact_id,
       exists (select 1 from messages m where m.outreach_id=$6::uuid and m.state is distinct from 'failed') counted,c.channel_id,h.kind,${canSend} live,c.resolved_at is not null resolved,
       c.outreach_held_at is not null held,
       coalesce(c.language,case when p.language in ('en','ar') then p.language end,w.locale) language,
       w.name business,p.name customer,coalesce(p.time_zone,w.time_zone) time_zone,w.outreach_policy policy,d.stage,
       (select max(m.created_at) from messages m where m.conversation_id=c.id and m.direction='incoming' and not ${byMachine('m')}) last_in,
       exists (select 1 from messages m where (m.conversation_id=c.id or ($5='agreed' and m.conversation_id in (select id from own)))
         and m.direction='incoming' and m.arrival>$4::bigint and not ${byMachine('m')}) answered,
       exists (select 1 from messages m where m.conversation_id=c.id and m.direction='outgoing' and not m.automated
         and m.state is distinct from 'failed' and m.arrival>$4::bigint) staff_wrote,
       exists (select 1 from outreach o where o.id=$6::uuid and c.assigned_at>o.created_at) handed,
       exists (select 1 from choice where purpose=$8 and status='opt-out'
         and ($11::uuid is null or verified_at>=(select a.created_at from messages a where a.id=$11::uuid))) opted_out,
       $11::uuid is not null or exists (select 1 from choice join conversations a on a.id=choice.conversation_id where choice.purpose=$8 and choice.status='opt-in'
         and (a.id=c.id or ($8='marketing' and a.channel_id is not distinct from c.channel_id and ${oneAddress('a', 'c')}))) opted_in,
       exists (select 1 from outreach_pauses u where u.target in ('all','workflow:'||$5::text,'channel:'||c.channel_id)) paused,
       exists (select 1 from orders r join quotes z on (z.workspace_id,z.id)=(r.workspace_id,r.quote_id)
         where case when ${asksToBuy('$5::text', '$10::uuid')} then z.opportunity_id in (select a.id from opportunities a
             where a.conversation_id in (select id from own))
           -- Access that ends goes on, unless the payment for more of it is the one somebody looks for.
           else z.opportunity_id=$2 and r.status='awaiting' end and ${underReview('r')}) in_review,
       ${inCase('c.contact_id')} in_case,
       s.name offer,s.amount,s.currency,s.expires_at>$7::timestamptz offer_open,s.status order_status,
       s.opened_at is not null opened,
       exists (select 1 from outreach o where o.id=$6::uuid and ${paidSince('c.contact_id', 'o.created_at')}) paid_since,
       exists (select 1 from outreach o where o.workflow='agreed' and o.state='scheduled' and o.id is distinct from $6::uuid
         and o.conversation_id in (select id from own)) agreed,
       (select count(*)::int from sent where about=coalesce($2::uuid,$1::uuid) and workflow not in ('manual','survey','broadcast','rule','agreed')) deal_sent,
       exists (select 1 from sent where workflow='survey' and settled_at>$7::timestamptz-interval '${surveyEveryDays} days') surveyed,
       (select count(*)::int from sent where settled_at>$7::timestamptz-interval '1 day') day_count,
       (select min(settled_at) from sent where settled_at>$7::timestamptz-interval '1 day') day_first,
       (select count(*)::int from sent where settled_at>$7::timestamptz-interval '7 days') week_count,
       (select min(settled_at) from sent where settled_at>$7::timestamptz-interval '7 days') week_first,
       coalesce((select json_build_object('enabled_at',case when b.stopped_at is null then b.approved_at end,'delay_minutes',0,
         'acts','send','channels','[]'::json,'text_en',b.text_en,'text_ar',b.text_ar,'templates',b.templates)
         from broadcasts b where b.id=$9::uuid),
       (select json_build_object('enabled_at',case when t.removed_at is null then r.enabled_at end,'delay_minutes',0,'acts',t.acts,
         'channels',r.channels,'text_en',t.text_en,'text_ar',t.text_ar,'templates',t.templates)
         from reminder_steps t join reminder_rules r on r.id=t.rule_id where t.id=$10::uuid),
       (select json_build_object('enabled_at',x.enabled_at,'delay_minutes',x.delay_minutes,'acts',x.acts,'channels',x.channels,
         'text_en',x.text_en,'text_ar',x.text_ar,'templates',x.templates) from outreach_workflows x where x.kind=$5::text)) settings
     from conversations c join workspaces w on w.id=c.workspace_id join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
     left join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     left join opportunities d on (d.workspace_id,d.id)=(c.workspace_id,$2::uuid)
     left join lateral (select q.name,q.amount,q.currency,q.expires_at,o.status,o.opened_at from quotes q join orders o
         on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
       where q.opportunity_id=d.id and ($3::text is null or o.ref=$3) order by q.created_at desc,q.id limit 1) s on true
     where c.id=$1`,
    [
      plan.conversation_id,
      plan.opportunity_id,
      plan.ref,
      plan.anchor,
      plan.workflow,
      plan.id,
      clock.toISOString(),
      plan.workflow === 'broadcast' ? 'marketing' : 'sales-followup',
      plan.broadcast_id ?? null,
      plan.step_id ?? null,
      plan.agreed_message_id ?? null,
    ],
  );
  return rows[0];
}

/** What the message may say about this customer and this offer. */
export async function valuesFor(
  tx: Transaction,
  { ref, day }: Pick<Plan, 'ref' | 'day'>,
  facts: Pick<Facts, 'customer' | 'business' | 'offer' | 'amount' | 'currency' | 'language'>,
): Promise<Values> {
  const { customer, business, offer, amount, currency, language } = facts;
  return {
    name: properName(customer),
    business,
    ...(offer && { offer }),
    ...(amount && currency && { amount: priced(amount, currency, language) }),
    ...(ref && { link: `${await homeOf(tx)}/pay/${ref}` }),
    ...(day && { date: spokenDate(day, language) }),
  };
}

/** What a task says: why the message did not go, and the words it would have carried, so somebody can still send them. */
export async function taskNote(tx: Transaction, plan: Plan, reason: string, clock: Date, locale: Language) {
  const why = taskNotes[locale][reason] ?? taskNotes[locale].byHand;
  if (!['rule', 'agreed', 'manual'].includes(plan.workflow)) return why;
  const facts = await factsOf(tx, plan, clock);
  // What staff should do is written for them. What the customer should read is written for the customer.
  const language = reason === 'byHand' ? locale : facts.language;
  const text = plan.text ?? facts.settings?.[`text_${language}`];
  const said = text && render(text, await valuesFor(tx, plan, { ...facts, language }));
  return (reason === 'byHand' && said ? said : [why, plan.purpose, said].filter(Boolean).join('\n\n')).slice(
    0,
    1000,
  );
}

const greeting: Record<Language, string> = { en: 'there', ar: 'عميلنا العزيز' };

/**
 * The one place that decides whether an automatic message may go out. Everything is read again each time, so it gives
 * the same answer minutes before a send as it does in a preview.
 */
export async function decide(
  tx: Transaction,
  plan: Plan,
  clock: Date,
  options: { finance?: boolean; settings?: Workflow } = {},
): Promise<Verdict> {
  const facts = await factsOf(tx, plan, clock);
  if (!facts) return stop('closed');
  const verdict = await (plan.workflow === 'rule' ? judgeRule : judge)(tx, plan, clock, facts, options);
  if (verdict.do !== 'send' || !verdict.live || facts.kind !== 'whatsapp') return verdict;
  const reason = await spendingStops(
    tx,
    {
      workspace: facts.workspace_id,
      conversation: plan.conversation_id,
      channel: facts.channel_id!,
      category: verdict.template?.category ?? null,
      outreach: plan.id,
    },
    clock,
  );
  if (!reason) return verdict;
  if (plan.workflow === 'rule') return { do: 'task', reason };
  // One switched off belongs to whoever has the chat. A broadcast waits for the switch, and nobody misses a survey.
  if (reason === 'paidOff' && plan.workflow !== 'broadcast')
    return plan.workflow === 'survey' ? stop(reason) : { do: 'task', reason };
  return { do: 'wait', reason, until: minutes(clock, 60) };
}

/**
 * A reminder of a rule belongs to its date. Nobody has to be silent for it, and it does not wait for a better day: what
 * may not go at its time is left to a person, with the reason.
 */
async function judgeRule(
  tx: Transaction,
  plan: Plan,
  clock: Date,
  facts: Facts,
  { finance = true, settings }: { finance?: boolean; settings?: Workflow },
): Promise<Verdict> {
  const rules = settings ?? facts.settings;
  if (!rules?.enabled_at) return stop('turnedOff');
  const drift = plan.id && (await driftOf(tx, plan.id));
  const missed = drift && drift.reason === 'movedPast';
  if (drift && !missed)
    return drift.reason ? stop(drift.reason) : { do: 'wait', reason: 'dateChanged', until: drift.due! };
  if (facts.opted_out) return stop('optedOut');
  if (facts.in_case) return stop('caseOpen');
  if (missed) return { do: 'task', reason: 'movedPast' };
  if (facts.in_review) return { do: 'wait', reason: 'paymentInReview', until: minutes(clock, 60) };
  if (clock.getTime() - plan.first_due_at.getTime() > staleRuleDays * 86_400_000)
    return { do: 'task', reason: 'tooLate' };
  if (!finance) return { do: 'wait', reason: 'financeUnavailable', until: minutes(clock, 15) };
  if (rules.acts === 'task') return { do: 'task', reason: 'byHand' };
  const blocked =
    (facts.agreed && 'agreed') ||
    (facts.held && 'held') ||
    (facts.paused && 'paused') ||
    (await planStops(tx, facts.workspace_id, 'messages', facts.counted ? 1 : 0)) ||
    // A payment link that no longer works helps nobody.
    (plan.ref && facts.order_status === 'awaiting' && !facts.offer_open && 'offerExpired');
  if (blocked) return { do: 'task', reason: blocked };
  const verdict = await compose(tx, plan, clock, facts, rules);
  if (verdict.do === 'send' || verdict.do === 'task') return verdict;
  return verdict.reason === 'quietHours' ? verdict : { do: 'task', reason: verdict.reason };
}

async function judge(
  tx: Transaction,
  plan: Plan,
  clock: Date,
  facts: Facts,
  { finance = true, settings }: { finance?: boolean; settings?: Workflow },
): Promise<Verdict> {
  const rules = settings ?? facts.settings;
  const agreed = plan.workflow === 'agreed';
  const automatic = plan.workflow !== 'manual' && !agreed;
  const survey = plan.workflow === 'survey';
  const broadcast = plan.workflow === 'broadcast';
  // A case or a payment somebody looks for can take days, and no follow-up is late because of that. News grows old.
  const waits = !broadcast && (facts.in_case || facts.in_review);
  const late = !waits && clock.getTime() - plan.first_due_at.getTime() > staleDays * 86_400_000;
  if (late && (survey || broadcast)) return stop('tooLate');
  if (
    automatic &&
    ((!rules?.enabled_at && !plan.test) ||
      (rules?.channels.length && !rules.channels.includes(facts.channel_id ?? '')))
  )
    return stop(broadcast ? 'broadcastStopped' : 'turnedOff');
  if (facts.opted_out) return stop('optedOut');
  if (facts.answered && !broadcast) return stop('replied');
  if (automatic && facts.staff_wrote && !broadcast) return stop('staffWrote');
  if (automatic && facts.handed && !broadcast && !survey) return stop('staffTook');
  if (survey) {
    if (!facts.resolved) return stop('reopened');
    if (facts.surveyed) return stop('askedRecently');
  } else if (!broadcast) {
    if (facts.resolved && !agreed) return stop('resolved');
    if (agreed && plan.id && facts.agreed && (await replaced(tx, plan.id))) return stop('replaced');
    if (automatic && facts.agreed) return stop('agreed');
    if (facts.paid_since && (agreed || !plan.opportunity_id)) return stop('paid');
    if (facts.stage === 'Lost') return stop('closed');
    if (['Paid', 'Active', 'Fulfilled'].includes(facts.stage ?? '')) return stop('paid');
    const stage = stageFor[plan.workflow];
    if (stage && facts.stage !== stage) return stop('movedOn');
    if (plan.workflow === 'unanswered' && facts.stage && facts.stage !== 'New') return stop('movedOn');
    if (plan.ref && facts.order_status !== 'awaiting') return stop('paid');
    if (plan.workflow === 'awaiting-payment' && facts.opened) return stop('movedOn');
    if (automatic && facts.deal_sent >= facts.policy.perDeal) return stop('alreadyReminded');
    // Whoever holds or pauses follow-ups for days meant to stop them. What a person planned or agreed is still missed.
    if (late) return automatic && (facts.held || facts.paused) ? stop('tooLate') : missing(plan, 'tooLate');
    if ((plan.ref || plan.workflow === 'offer-sent') && !facts.offer_open)
      return missing(plan, 'offerExpired');
  }

  if (facts.held) return { do: 'wait', reason: 'held', until: minutes(clock, 60) };
  if (facts.in_case) return { do: 'wait', reason: 'caseOpen', until: minutes(clock, 60) };
  if (facts.paused) return { do: 'wait', reason: 'paused', until: minutes(clock, 15) };
  const stopped = await planStops(tx, facts.workspace_id, 'messages', facts.counted ? 1 : 0);
  if (stopped) return { do: 'wait', reason: stopped, until: minutes(clock, 60) };
  if (facts.in_review) return { do: 'wait', reason: 'paymentInReview', until: minutes(clock, 60) };
  if (!finance) return { do: 'wait', reason: 'financeUnavailable', until: minutes(clock, 15) };
  if (automatic && !survey && rules?.acts === 'task') return { do: 'task', reason: 'byHand' };
  return compose(tx, plan, clock, facts, rules);
}

/** Two can stand side by side for a moment when two profiles are joined. The one agreed last counts. */
const replaced = async (tx: Transaction, id: string) =>
  (
    await tx.query<{ yes: boolean }>(
      `select exists (select 1 from outreach n join conversations c on c.id=n.conversation_id where n.workflow='agreed'
         and n.state='scheduled' and (n.created_at,n.id)>(o.created_at,o.id) and c.contact_id=k.contact_id) yes
       from outreach o join conversations k on k.id=o.conversation_id where o.id=$1`,
      [id],
    )
  ).rows[0].yes;

/** Whether this customer may be written to now, and the exact words they would get. */
async function compose(
  tx: Transaction,
  plan: Plan,
  clock: Date,
  facts: Facts,
  rules: Workflow | null,
): Promise<Verdict> {
  const automatic = plan.workflow !== 'manual' && plan.workflow !== 'agreed';
  const survey = plan.workflow === 'survey';
  const broadcast = plan.workflow === 'broadcast';
  const since = facts.last_in ? clock.getTime() - facts.last_in.getTime() : Infinity;
  const hours = facts.kind && replyHours[facts.kind];
  const restricted = !!hours;
  const open = !hours || since < hours * 3_600_000 - windowMargin;
  // Offers to many people need a clear yes from each of them, even in a chat that is open now.
  const implied =
    !broadcast && facts.policy.consent === 'wroteFirst' && open && since < impliedDays * 86_400_000;
  /** Nobody is waiting for these, so what cannot go is dropped and no one gets a task. */
  const unasked = survey || broadcast;
  if (!facts.opted_in && !(survey && open) && !implied)
    return unasked ? stop(broadcast ? 'noMarketing' : 'noConsent') : missing(plan, 'noConsent');
  if (facts.channel_id && !facts.live)
    return unasked ? stop('channelOff') : { do: 'task', reason: 'channelOff' };

  const quiet = quietUntil(
    clock.toISOString(),
    facts.time_zone,
    facts.policy.quietFrom,
    facts.policy.quietTo,
  );
  if (quiet && !plan.test) return { do: 'wait', reason: 'quietHours', until: new Date(quiet) };
  // Someone asked for this one message at this time, but it still counts towards what the customer receives.
  if (!plan.test && facts.week_count >= facts.policy.perWeek)
    return { do: 'wait', reason: 'enoughThisWeek', until: minutes(facts.week_first!, 7 * 1440 + 1) };
  if (!plan.test && facts.day_count >= facts.policy.perDay)
    return { do: 'wait', reason: 'enoughToday', until: minutes(facts.day_first!, 1441) };

  const live = !!facts.channel_id;
  if (plan.template) {
    const now = await plannedTemplate(tx, facts.channel_id!, plan.template);
    if (!now) return { do: 'task', reason: 'noTemplate' };
    if (!suits(plan.workflow, now)) return { do: 'task', reason: 'wrongTemplate' };
    return { do: 'send', text: plan.text!, template: { ...plan.template, category: now.category }, live };
  }
  const values = await valuesFor(tx, plan, facts);
  // A broadcast in one language still reaches someone whose language changed after it was planned.
  const spoken: Language =
    broadcast && !rules?.[`text_${facts.language}`] && !rules?.templates[facts.language]
      ? facts.language === 'ar'
        ? 'en'
        : 'ar'
      : facts.language;
  // Everyone on WhatsApp gets the wording it approved, whether or not they wrote today.
  if (open && !(broadcast && facts.kind === 'whatsapp')) {
    const wording = plan.text ?? rules?.[`text_${spoken}`];
    const text = [render(wording!, values)];
    if (facts.kind === 'email') {
      const { page } = await leaveLinks(
        { workspace: facts.workspace_id, conversation: plan.conversation_id },
        await homeOf(tx),
      );
      text.push(leaveLine[spoken].replace('{page}', page));
    } else if (broadcast) text.push(stopLine[spoken]);
    return { do: 'send', text: text.join('\n\n'), template: null, live };
  }
  if (facts.kind !== 'whatsapp')
    return unasked ? stop('windowClosed') : { do: 'task', reason: 'windowClosed' };
  const choice = automatic ? rules?.templates[spoken] : undefined;
  const template = choice && (await findTemplate(tx, plan.workflow, facts.channel_id!, choice.name, spoken));
  const without = (reason: string): Verdict => (unasked ? stop(reason) : { do: 'task', reason });
  if (!template) return without('noTemplate');
  if (!suits(plan.workflow, template)) return without('wrongTemplate');
  const filled: Record<string, string> = {};
  for (const field of template.fields) {
    const from = choice!.values[field];
    const value = values[from] || (from === 'name' ? greeting[spoken] : '');
    if (!value) return without('noTemplate');
    filled[field] = value;
  }
  const { name, language, category } = template;
  return {
    do: 'send',
    text: fillTemplate(template, filled),
    template: { name, language, category, values: filled },
    live,
  };
}
