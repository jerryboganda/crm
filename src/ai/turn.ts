import { audit } from '../access.ts';
import { chatPicture } from '../attachments.ts';
import { inCase } from '../case-hold.ts';
import { hasLeft } from '../consent.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import { enqueue, type Job } from '../jobs.ts';
import { imagesNow, pictureFor } from '../library.ts';
import { type Offer, offersNow, prepareOffer, standingOffer } from '../offers.ts';
import { queueAnswer } from '../outbox.ts';
import { holdOutreach } from '../outreach-stop.ts';
import { type Language, priced } from '../outreach-text.ts';
import { planStops } from '../platform/usage.ts';
import { asksToStop } from '../stop-words.ts';
import { agentChat, type AgentChat, answersADay, answersToday } from './agent-chat.ts';
import { agentTask, questionOf, questionsIn, saysAlready, shorten } from './agent-task.ts';
import { agentWords } from './agent-words.ts';
import { modeIn, wasQuoted } from './arrival.ts';
import { compose, type DraftSource, factsIn, keepDraft } from './drafts.ts';
import { settingsOf } from './gateway.ts';
import { greet } from './greeting.ts';
import { handOver, type Letting } from './handover.ts';
import { handoverReasons, type HandoverReason } from './handover-reasons.ts';
import { complains, onlyGreets, saysPaid, saysYes, seesAnotherTotal, wantsPerson } from './hearing.ts';
import { asksAboutSomething } from './lookup.ts';
import type { Mode } from './mode.ts';
import { customerOf, followupFrom, keepFacts, learn, planFollowup, recordAgreed } from './notes.ts';

/** How long the words of a voice note may take before a person listens to it. */
const listensFor = 90;
const listensAgain = 5;
const longest = 4000;

type Asked = { id: string; at: Date; said: string };
type Work = { mode: Exclude<Mode, 'off'>; asked: Asked; chat: AgentChat | undefined };

/** The message to answer: the newest one of the customer, while nothing has answered it. */
const openQuestion = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ id: string; at: Date }>(
      `select m.id,m.created_at at from messages m where m.conversation_id=$1 and m.direction='incoming' and not m.imported
         and m.needs_answer and not exists (select 1 from messages o where o.conversation_id=$1 and o.direction='outgoing'
           and not o.automated and o.state is distinct from 'failed' and o.arrival>m.arrival)
         and not exists (select 1 from ai_drafts d left join messages s on s.id=d.message_id
           where d.answers_id=m.id and d.state<>'discarded' and s.state is distinct from 'failed')
         and not exists (select 1 from messages o where o.answers_id=m.id and o.state is distinct from 'failed')
       order by m.arrival desc limit 1`,
      [conversation],
    )
  ).rows[0];

/** A picture was only offered once the question about it left. An answer that was overtaken never asked. */
async function heard(tx: Transaction, conversation: string, chat: AgentChat | undefined) {
  if (!chat?.offered_image) return chat;
  const { rows } = await tx.query<{ left: boolean }>(
    `select state<>'failed' and (state<>'queued' or attempted_at is not null) "left" from messages
     where conversation_id=$1 and answers_id is not null order by arrival desc limit 1`,
    [conversation],
  );
  if (rows[0]?.left) return chat;
  const compared = chat.notes.compared?.filter((image) => image !== chat.offered_image);
  return { ...chat, offered_image: null, notes: { ...chat.notes, compared } };
}

type Part = {
  text: string;
  type: string | null;
  file: string | null;
  at: Date;
  heard: string | null;
  sure: boolean;
  failed: boolean;
  /** Read by the person who started the agent again since. */
  read: boolean;
};
/** Everything the customer sent since the last answer, each file with the words that were heard in it. */
const partsOf = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<Part>(
      `select m.text,a.id file,m.created_at at,t.text heard,
         case when a.voice or a.media_type like 'audio/%' then 'voice' when a.id is not null then 'file' end "type",
         coalesce(t.confirmed_at is not null or t.unclear='[]'::jsonb,false) sure,
         a.failure is not null or t.failure is not null and t.text is null failed,
         exists (select 1 from agent_chats s where s.conversation_id=$1 and m.created_at<=s.restarted_at) "read"
       from messages m left join attachments a on (a.workspace_id,a.message_id)=(m.workspace_id,m.id)
         left join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id)
       where m.conversation_id=$1 and m.direction='incoming' and not m.imported and m.needs_answer
         and m.arrival>coalesce((select max(o.arrival) from messages o where o.conversation_id=$1 and o.direction='outgoing'
           and o.state is distinct from 'failed' and (o.answers_id is not null or not o.automated)),0)
       order by m.arrival,a.created_at`,
      [conversation],
    )
  ).rows;

/** Reads what the customer sent, or says why a person has to, or waits for the words of a voice note. */
async function readQuestion(tx: Transaction, conversation: string, voice: boolean) {
  const parts = await partsOf(tx, conversation);
  const fresh = parts.filter(({ read }) => !read);
  if (fresh.some(({ type }) => type === 'file')) return { reason: 'file' as const };
  for (const part of fresh.filter(({ type }) => type === 'voice')) {
    if (part.failed || !voice || (part.heard && !part.sure)) return { reason: 'voice' as const };
    if (!part.heard)
      return Date.now() - +part.at > listensFor * 1000 ? { reason: 'voice' as const } : { waits: true };
  }
  const wordsOf = (some: Part[]) =>
    some
      .flatMap(({ text, heard }) => [text, heard ?? ''])
      .filter(Boolean)
      .join('\n')
      .trim();
  const news = wordsOf(fresh);
  const said = news || wordsOf(parts.slice(-1));
  return said ? { said, news } : { reason: 'file' as const };
}

/** What a person has to do with this chat before any model is asked, or nothing. */
async function standsInTheWay(
  tx: Transaction,
  workspace: string,
  conversation: string,
  said: string,
): Promise<Letting | null> {
  const { rows } = await tx.query(
    `select 1 from conversations c where c.id=$1 and ${inCase('c.contact_id')}`,
    [conversation],
  );
  if (rows.length) return { reason: 'caseOpen' };
  if (asksToStop(said) || (await hasLeft(tx, workspace, conversation))) return { reason: 'optedOut' };
  if (saysPaid(said) && (await wasQuoted(tx, conversation)))
    return { reason: 'payment', trouble: 'payment', paid: true };
  if (wantsPerson(said)) return { reason: 'asked' };
  if (seesAnotherTotal(said) && (await wasQuoted(tx, conversation))) return { reason: 'total' };
  if ((await answersToday(tx, conversation)) >= answersADay) return { reason: 'tooMany' };
  if (await planStops(tx, workspace, 'messages')) return { reason: 'service' };
  return null;
}

/** Answers one customer, or writes a suggestion where staff send everything. Every turn ends in one of three ways. */
export async function answerCustomer({ workspace_id: workspace, subject: conversation }: Job) {
  const began = performance.now();
  const work = await scoped('', workspace, async (tx): Promise<Work | null> => {
    const chat = await heard(tx, conversation, await agentChat(tx, conversation));
    const mode = await modeIn(tx, conversation);
    const asked = await openQuestion(tx, conversation);
    // It was called and may not answer any more. The customer must not wait for something that will not come.
    if (mode !== 'automatic' && chat?.busy_until && asked) {
      await handOver(tx, workspace, conversation, { reason: 'off' });
      return null;
    }
    if (mode === 'off') return null;
    if (!asked) return null;
    const read = await readQuestion(tx, conversation, !!(await settingsOf(tx))?.voice);
    if (read.waits) {
      await enqueue(tx, workspace, 'agent.reply', conversation, listensAgain);
      return null;
    }
    const said = read.said ?? '';
    const stands = read.reason
      ? { reason: read.reason }
      : await standsInTheWay(tx, workspace, conversation, read.news ?? '');
    if (!stands) return { mode, chat, asked: { ...asked, said } };
    if (mode === 'automatic') await handOver(tx, workspace, conversation, stands);
    return null;
  });
  if (!work) return;
  const { mode, asked, chat } = work;
  const lets = (letting: Letting) =>
    mode === 'automatic'
      ? scoped('', workspace, (tx) => letGo(tx, workspace, conversation, asked, letting))
      : null;
  if (mode === 'automatic' && chat?.offered_image && saysYes(asked.said)) {
    const copy = await copyOf(workspace, conversation, chat.offered_image);
    if ('reason' in copy) await lets(copy);
    else await sendPicture(workspace, conversation, asked, copy);
    return;
  }

  let turn: Awaited<ReturnType<typeof write>>;
  try {
    turn = await write(workspace, conversation, mode, asked, chat);
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    await lets({ reason: 'service' });
    return;
  }
  const { text, image, offered, facts, written, unclear } = turn;
  const picture =
    mode === 'automatic' && image && !turn.lets ? await copyOf(workspace, conversation, image) : null;
  // The words speak of the picture, so they do not go without it.
  const letting = picture && 'reason' in picture ? picture : turn.lets;
  const files = picture && 'id' in picture ? [picture] : [];
  const lookupMs = turn.lookupMs - Math.round(began);
  const totalMs = Math.max(lookupMs, Math.round(performance.now() - began));
  const greets = !!text && !!facts.voice && !!facts.greets;
  const whole = (greets ? `${greet(facts.voice!, facts.customer)}\n\n${text}` : text).slice(0, longest);
  const kept = {
    ...{ id: crypto.randomUUID(), conversation, by: null, answers: asked.id, text: whole, lookupMs, totalMs },
    ...{ language: facts.language, service: written.service, topicId: written.topic?.id ?? null },
    introducesAs: greets ? facts.voice!.name : null,
    sources: turn.sources,
    help: letting ? letting.reason : null,
    question: letting ? written.question : null,
  };
  const suggest = async (tx: Transaction) => {
    if (!whole && !kept.help) return;
    await keepDraft(tx, workspace, kept);
    await audit(tx, workspace, 'system', 'ai.drafted', kept.id);
  };

  await scoped('', workspace, async (tx) => {
    if (!(await stillOpen(tx, workspace, conversation, asked, mode))) return;
    await keepLearned(tx, workspace, conversation, chat, turn, mode === 'automatic' && !letting);
    if (mode === 'drafts') return suggest(tx);
    await tx.query('update agent_chats set unclear=$2,offered_image=$3 where conversation_id=$1', [
      ...[conversation, unclear, letting ? null : offered],
    ]);
    if (letting) {
      // The words are fine and only the topic is not the agent's yet, so staff can still use them.
      if (letting.reason === 'notApproved') await suggest(tx);
      return void (await handOver(tx, workspace, conversation, letting));
    }
    if (written.topic && !written.topic.sells) await holdOutreach(tx, conversation, null);
    const [message] = await queueAnswer(tx, workspace, conversation, {
      ...{ answers: asked.id, text: whole, files, introduces: greets },
    });
    await keepDraft(tx, workspace, { ...kept, message });
    await audit(tx, workspace, 'system', 'agent.answered', conversation);
  }).catch(async (error) => {
    if (!(error instanceof ClientError)) throw error;
    await lets({ reason: 'notSent' });
  });
}

/** Writes down what this turn brought, on top of what staff may have changed in the notes since it began. */
async function keepLearned(
  tx: Transaction,
  workspace: string,
  conversation: string,
  chat: AgentChat | undefined,
  { news, found, contact, facts }: Awaited<ReturnType<typeof write>>,
  asked: boolean,
) {
  await tx.query(
    'insert into agent_chats (workspace_id,conversation_id) values ($1,$2) on conflict do nothing',
    [workspace, conversation],
  );
  const { rows } = await tx.query<Pick<AgentChat, 'notes'>>(
    'select notes from agent_chats where conversation_id=$1 for update',
    [conversation],
  );
  const before = { ...rows[0].notes, ...(chat?.notes.compared && { compared: chat.notes.compared }) };
  // A question that is not sent was never asked.
  const learned = learn(before, asked ? news : { ...news, asks: null, compared: null }, facts.lines);
  if (news.followup?.message) await recordAgreed(tx, workspace, news.followup.message);
  const notes = await planFollowup(tx, workspace, conversation, 'system', before, learned);
  await tx.query(
    `update agent_chats set notes=$2::jsonb,notes_version=notes_version+(notes is distinct from $2::jsonb)::int,
       language=coalesce($3,language) where conversation_id=$1`,
    [conversation, JSON.stringify(notes), facts.asksFor ?? null],
  );
  await keepFacts(tx, workspace, contact, found);
}

/** Whether the answer is still wanted: nobody took the chat, nobody answered and the customer wrote nothing more. */
async function stillOpen(tx: Transaction, workspace: string, conversation: string, asked: Asked, mode: Mode) {
  await tx.query('select 1 from conversations where id=$1 for no key update', [conversation]);
  if ((await openQuestion(tx, conversation))?.id !== asked.id) return false;
  if ((await modeIn(tx, conversation)) === mode) return true;
  // Somebody turned the switch meanwhile, so this turn starts again as the switch stands now.
  await enqueue(tx, workspace, 'agent.reply', conversation);
  return false;
}

async function letGo(
  tx: Transaction,
  workspace: string,
  conversation: string,
  asked: Asked,
  letting: Letting,
) {
  if (await stillOpen(tx, workspace, conversation, asked, 'automatic'))
    await handOver(tx, workspace, conversation, letting);
}

type Copy = NonNullable<Awaited<ReturnType<typeof chatPicture>>>;
/** The picture to send, or why a person has to: it has ended, or it cannot go to this chat. */
async function copyOf(workspace: string, conversation: string, image: string): Promise<Copy | Letting> {
  try {
    return (await chatPicture(workspace, conversation, image)) ?? { reason: 'expired' };
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    return { reason: 'notSent' };
  }
}

async function sendPicture(workspace: string, conversation: string, asked: Asked, copy: Copy) {
  await scoped('', workspace, async (tx) => {
    if (!(await stillOpen(tx, workspace, conversation, asked, 'automatic'))) return;
    await tx.query('update agent_chats set offered_image=null,unclear=0 where conversation_id=$1', [
      conversation,
    ]);
    await queueAnswer(tx, workspace, conversation, {
      ...{ answers: asked.id, text: copy.caption, files: [copy], introduces: false },
    });
    await audit(tx, workspace, 'system', 'agent.answered', conversation);
  });
}

const troubles = {
  access: 'sign-in',
  payment: 'payment',
  refund: 'refund',
  complaint: 'complaint',
} as const;
const reasonOf = (help: string): HandoverReason =>
  handoverReasons.find((reason) => reason === help) ?? 'decision';
/** Why an offer could not be prepared, in the words that staff know from suggestions. */
const refusals: Record<string, HandoverReason> = {
  chooseAccount: 'chooseAccount',
  priceExpired: 'expired',
  outOfStock: 'decision',
  siteUnavailable: 'pricesUnavailable',
};

/** Asks the model and settles what its answer leads to. Everything that matters is decided here and not by the model. */
async function write(
  workspace: string,
  conversation: string,
  mode: Mode,
  asked: Asked,
  chat: AgentChat | undefined,
) {
  const { facts, customer, approved } = await scoped('', workspace, async (tx) => ({
    facts: await factsIn(tx, conversation),
    customer: await customerOf(tx, conversation),
    approved: new Set(
      (
        await tx.query<{ id: string }>(
          'select id from agent_topics where approved_at is not null and archived_at is null',
        )
      ).rows.map(({ id }) => id),
    ),
  }));
  const offers = await offersNow(workspace, conversation).catch((error) => {
    if (error instanceof ClientError) return null;
    throw error;
  });
  const lookupMs = Math.round(performance.now());
  const need = { operation: 'agent' as const, subject: conversation };
  const before = chat?.notes ?? {};
  const { lines, language, customer: name, staff } = facts;
  const about = { customer, notes: before, lines, offers, language, names: { customer: name, staff } };
  const { task, factsOf, asksFor, unsuited } = agentTask(about);
  const written = await compose(workspace, need, facts, offers, task);
  const { value, topic, finish, offerOf } = written;
  const found = factsOf(value);
  const followup = followupFrom(value.followup, customer.zone, lines);
  const product = offerOf(value.buy) ?? offerOf(value.recommends);
  const why = shorten(finish(value.why).text ?? '');
  const asks = asksFor(value);
  const news = {
    ...{ purpose: value.purpose, message: asked.id, details: value.details, followup, asks },
    product: product && { name: product.title, why },
    compared: null as string | null,
  };
  const base = {
    ...{ facts, written, news, found, contact: customer.contact, lookupMs },
    ...{ offered: null as string | null, unclear: 0 },
  };
  const lets = (letting: Letting) => ({
    ...{ ...base, lets: { toSettle: written.question, ...letting }, image: null },
    ...{ text: written.text, sources: written.sources },
  });

  const { purpose } = value;
  if (purpose === 'person') return lets({ reason: 'asked' });
  if (value.differs && (facts.quotes.length || purpose === 'payment')) return lets({ reason: 'total' });
  if (purpose in troubles)
    return lets({
      reason: purpose === 'payment' ? 'payment' : 'trouble',
      trouble: troubles[purpose as keyof typeof troubles],
      paid: value.paid || saysPaid(asked.said),
    });
  // Whoever is unhappy is not sold anything, whatever the model made of it.
  const unhappy = complains(asked.said);
  if (unhappy) return lets({ reason: 'trouble', trouble: unhappy });
  if (value.paid && facts.quotes.length) return lets({ reason: 'payment', trouble: 'payment', paid: true });
  // A colleague settled when to write, and the customer now says another time.
  const agreed = before.followup;
  if (agreed?.edited && followup?.at && Date.parse(followup.at) !== Date.parse(agreed.at ?? ''))
    return lets({ reason: 'decision' });
  if (topic?.route === 'team')
    return lets({
      ...{ reason: 'topic', team: topic.team!, holds: !topic.sells },
      helper: { en: topic.helperEn!, ar: topic.helperAr! },
    });
  if (purpose === 'unclear') {
    if (chat?.unclear || !written.text) return lets({ reason: 'unclear' });
    return { ...base, lets: null, text: written.text, sources: written.sources, image: null, unclear: 1 };
  }
  // Without a topic only small talk is left, and nobody has to approve a thank you.
  const chats =
    !topic &&
    purpose === 'other' &&
    (asked.said.split('\n').every(onlyGreets) || !asksAboutSomething(asked.said));
  // An offer to buy is a source by itself, and the words around it come from the app.
  const wanted = offerOf(value.buy);
  if (wanted && unsuited(wanted.id, found)) return lets({ reason: 'unsuited' });
  // Without a source only what states nothing may go: the question by itself, or the time that the customer agreed to.
  const unsourced = value.help === 'none' && written.help === 'policy' && !!written.text;
  const plain = wanted
    ? ''
    : followup?.at && value.help === 'none' && (unsourced || !topic)
      ? agentWords[language].again.replace('{time}', timeIn(followup.at, customer.zone, language))
      : unsourced && !chats
        ? questionOf(written.text)
        : '';
  const founded = value.help === 'none' && (wanted || plain || (written.text && chats));
  if (written.help && !(written.help === 'policy' && founded))
    return lets({ reason: reasonOf(written.help) });
  if (mode === 'automatic' && !chats && !(followup?.at && !topic) && !(topic && approved.has(topic.id)))
    return lets({ reason: 'notApproved' });
  if (wanted && mode === 'automatic') {
    if (!why) return lets({ reason: 'draftRefused' });
    try {
      const quote = await quoteFor(workspace, conversation, wanted, offers?.offers);
      const { name, amount, currency } = quote.offer;
      const text = [
        why,
        `${name}: ${priced(amount, currency, facts.language)}\n${quote.url}`,
        agentWords[facts.language].checkTotal,
      ].join('\n\n');
      const at = new Date().toISOString();
      const sources: DraftSource[] = [wanted, { kind: 'quote', id: quote.id, title: name, at, until: null }];
      return { ...base, lets: null, text, sources, image: null };
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      return lets({ reason: refusals[error.code] ?? 'price' });
    }
  }

  if (plain) return { ...base, lets: null, text: plain, sources: [], image: null };
  if (!written.text) return lets({ reason: 'policy' });
  // One question at a time, so the picture waits when the reply already asks something.
  const offered =
    written.image || questionsIn(written.text)
      ? null
      : await comparisonOf(workspace, conversation, facts.language, written.sources, before.compared);
  const explains = product && why && !saysAlready(written.text, why);
  const text = !explains
    ? written.text
    : questionsIn(written.text)
      ? `${why}\n\n${written.text}`
      : `${written.text}\n\n${why}`;
  return {
    ...{ ...base, lets: null, sources: written.sources, image: written.image?.id ?? null },
    offered: mode === 'automatic' ? offered : null,
    news: { ...news, compared: offered },
    text: offered ? `${text}\n\n${agentWords[facts.language].compare}` : text,
  };
}

const timeIn = (at: string, zone: string, language: Language) =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    ...{ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' },
    ...{ timeZone: zone, timeZoneName: 'longGeneric' },
  }).format(new Date(at));

/** The approved picture that compares the offers of a reply, unless this customer was asked about it or has it. */
const comparisonOf = (
  workspace: string,
  conversation: string,
  language: Language,
  sources: DraftSource[],
  compared: string[] = [],
) =>
  scoped('', workspace, async (tx) => {
    const products = sources.flatMap(({ kind, id }) => (kind === 'offer' ? id : []));
    if (products.length < 2) return null;
    const image = pictureFor(await imagesNow(tx, language), products);
    if (!image || compared.includes(image.id)) return null;
    const { rows } = await tx.query(
      'select 1 from attachments where conversation_id=$1 and image_id=$2 and message_id is not null',
      [conversation, image.id],
    );
    return rows.length ? null : image.id;
  });

/**
 * Opens a sale that belongs to nobody yet, or goes on with the one this chat has, and has the offer priced. An offer that
 * still stands at this price keeps its payment link, so asking twice never makes a second order.
 */
async function quoteFor(
  workspace: string,
  conversation: string,
  { id: product, title }: DraftSource,
  offers: Offer[] = [],
) {
  const now = offers.find((offer) => offer.product === product);
  const { opportunity, standing } = await scoped('', workspace, async (tx) => {
    await tx.query('select 1 from conversations where id=$1 for no key update', [conversation]);
    const { rows } = await tx.query<{ id: string }>(
      `select id from opportunities where conversation_id=$1 and excluded_as is null
         and stage not in ('Lost','Paid','Active','Fulfilled') order by created_at desc,id limit 1`,
      [conversation],
    );
    if (rows[0])
      return {
        opportunity: rows[0].id,
        standing: now && !now.blocked ? await standingOffer(tx, rows[0].id, now) : null,
      };
    const id = crypto.randomUUID();
    await tx.query(
      `insert into opportunities (workspace_id,id,conversation_id,name,intent,source_touch_id)
       values ($1,$2,$3,$4,'buy',(select v.id from touches v where (v.workspace_id,v.conversation_id)=($1,$3)
         order by v.occurred_at desc,v.id limit 1))`,
      [workspace, id, conversation, title.slice(0, 140)],
    );
    await audit(tx, workspace, 'system', 'opportunity', id);
    return { opportunity: id, standing: null };
  });
  return standing ?? prepareOffer('', workspace, { action: 'quote', opportunity, product });
}
