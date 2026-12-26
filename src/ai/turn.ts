import { audit } from '../access.ts';
import { chatPicture } from '../attachments.ts';
import { inCase } from '../case-hold.ts';
import { hasLeft } from '../consent.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import { enqueue, type Job } from '../jobs.ts';
import { writtenIn } from '../knowledge.ts';
import { imagesNow, pictureFor } from '../library.ts';
import { type Offer, offersNow, prepareOffer, standingOffer } from '../offers.ts';
import { queueAnswer } from '../outbox.ts';
import { agreeForAgent } from '../outreach-manual.ts';
import { holdOutreach, keepAgreed } from '../outreach-stop.ts';
import type { Language } from '../outreach-text.ts';
import { planStops } from '../platform/usage.ts';
import { agentChat, type AgentChat, type AgentNotes, answersToday } from './agent-chat.ts';
import { agentWords } from './agent-words.ts';
import { approvedTopics } from './agent.ts';
import { modeIn, wasQuoted } from './arrival.ts';
import {
  type Asked,
  decide,
  type Part,
  readParts,
  type Standing,
  standsInTheWay,
  type Turn,
  wantsPicture,
} from './decide.ts';
import { type DraftSource, factsIn, keepDraft } from './drafts.ts';
import { settingsOf } from './gateway.ts';
import type { Timed } from './agreed-time.ts';
import { greet } from './greeting.ts';
import { handOver, type Letting } from './handover.ts';
import type { Mode } from './mode.ts';
import { customerOf, keepFacts, learn, planFollowup, recordAgreed } from './notes.ts';

const listensAgain = 5;
const longest = 4000;

/** With what the last answer was about, and whether the agent may still answer that. */
type Heard = AgentChat & { about?: { topic: string | null; still: boolean } };
type Work = { mode: Exclude<Mode, 'off'>; asked: Asked; chat: Heard | undefined };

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

/** What was asked at the end of an answer counts once that answer left. One that was overtaken never asked. */
async function heard(
  tx: Transaction,
  conversation: string,
  chat: Heard | undefined,
): Promise<Heard | undefined> {
  if (!chat?.offered_image && !chat?.notes.followup?.open) return chat;
  const { rows } = await tx.query<{ left: boolean; topic: string | null; still: boolean }>(
    `select m.state<>'failed' and (m.state<>'queued' or m.attempted_at is not null) "left",
       t.id topic,t.id is null or t.approved_at is not null and t.archived_at is null still
     from messages m left join ai_drafts d on (d.workspace_id,d.message_id)=(m.workspace_id,m.id)
       left join agent_topics t on (t.workspace_id,t.id)=(d.workspace_id,d.topic_id)
     where m.conversation_id=$1 and m.answers_id is not null order by m.arrival desc limit 1`,
    [conversation],
  );
  if (rows[0]?.left) return { ...chat, about: rows[0] };
  const { followup } = chat.notes;
  return {
    ...chat,
    offered_image: null,
    notes: {
      ...chat.notes,
      compared: chat.notes.compared?.filter((image) => image !== chat.offered_image),
      followup: followup?.open ? { ...followup, open: 'when' as const } : followup,
    },
  };
}

/** Everything the customer sent since the last answer, each file with the words that were heard in it. */
const partsOf = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<Part & { file: string | null }>(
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

const standingOf = async (tx: Transaction, workspace: string, conversation: string): Promise<Standing> => ({
  inCase: !!(
    await tx.query(`select 1 from conversations c where c.id=$1 and ${inCase('c.contact_id')}`, [
      conversation,
    ])
  ).rows.length,
  left: await hasLeft(tx, workspace, conversation),
  quoted: await wasQuoted(tx, conversation),
  answers: await answersToday(tx, conversation),
  spent: !!(await planStops(tx, workspace, 'messages')),
});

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
    const read = readParts(await partsOf(tx, conversation), !!(await settingsOf(tx))?.voice);
    if (read.waits) {
      await enqueue(tx, workspace, 'agent.reply', conversation, listensAgain);
      return null;
    }
    const said = read.said ?? '';
    const stands = read.reason
      ? { reason: read.reason }
      : standsInTheWay(read.news ?? '', await standingOf(tx, workspace, conversation));
    if (!stands) return { mode, chat, asked: { id: asked.id, said } };
    if (mode === 'automatic') await handOver(tx, workspace, conversation, stands);
    return null;
  });
  if (!work) return;
  const { mode, asked, chat } = work;
  const lets = (letting: Letting) =>
    mode === 'automatic'
      ? scoped('', workspace, (tx) => letGo(tx, workspace, conversation, asked, letting))
      : null;
  const wanted = mode === 'automatic' && wantsPicture(chat?.offered_image, asked.said);
  if (wanted) {
    // The offer was made about a topic that the agent could answer then.
    if (!chat?.about?.still) return void (await lets({ reason: 'notApproved' }));
    const copy = await copyOf(workspace, conversation, wanted);
    if ('reason' in copy) await lets(copy);
    else await sendPicture(workspace, conversation, asked, copy, wanted, chat.about.topic);
    return;
  }

  let turn: Turn;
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
  { news, found, contact, facts, timed }: Turn,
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
  const learned = learn(
    before,
    asked ? { ...news, followup: null } : { ...news, asks: null, compared: null },
    facts.lines,
  );
  if (!asked && news.followup?.message) await recordAgreed(tx, workspace, news.followup.message);
  const notes = asked
    ? await keepTime(tx, workspace, conversation, before, learned, timed, facts.language)
    : await planFollowup(tx, workspace, conversation, 'system', before, withoutOpen(learned));
  await tx.query(
    `update agent_chats set notes=$2::jsonb,notes_version=notes_version+(notes is distinct from $2::jsonb)::int,
       language=coalesce($3,language) where conversation_id=$1`,
    [conversation, JSON.stringify(notes), facts.asksFor ?? null],
  );
  await keepFacts(tx, workspace, contact, found);
}

/** A question about a time that was never answered goes away with the chat. What stood before it still stands. */
const withoutOpen = (notes: AgentNotes): AgentNotes => {
  if (!notes.followup?.open) return notes;
  const { open, day, time, zone, ...kept } = notes.followup;
  return { ...notes, followup: kept };
};

/**
 * What this answer does to the time that the customer agreed to. A yes records it, an answer about something else lets an
 * open question go, and a time that was recorded stands although the customer has written since.
 */
async function keepTime(
  tx: Transaction,
  workspace: string,
  conversation: string,
  before: AgentNotes,
  learned: AgentNotes,
  timed: Timed | null,
  language: Language,
): Promise<AgentNotes> {
  const { outreach: earlier } = before.followup ?? {};
  const record = timed?.record;
  // An earlier time stands until the customer has said yes to another one.
  if (!record && earlier) await keepAgreed(tx, workspace, conversation, earlier);
  if (!timed) return withoutOpen(learned);
  const { followup } = timed;
  if (!record || !followup.message) return { ...learned, followup: { ...followup, outreach: earlier } };
  await recordAgreed(tx, workspace, followup.message);
  const about = learned.product?.name.replace(/[{}]/g, '');
  const outreach = await agreeForAgent(tx, workspace, {
    ...{ conversation, message: followup.message, due: record.at, zone: record.zone },
    purpose: (about ?? followup.said).slice(0, 200),
    text: about
      ? agentWords[language].keepsAbout.replace('{about}', () => about)
      : agentWords[language].keeps,
  });
  const agreed = { ...learned, followup };
  // Where no message may go, a colleague writes at that time. Never both.
  if (!outreach) return planFollowup(tx, workspace, conversation, 'system', before, agreed);
  await planFollowup(tx, workspace, conversation, 'system', before, {
    ...learned,
    followup: { ...followup, at: null },
  });
  return { ...learned, followup: { ...followup, task: undefined, outreach } };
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

async function sendPicture(
  workspace: string,
  conversation: string,
  asked: Asked,
  copy: Copy,
  image: string,
  topicId: string | null,
) {
  await scoped('', workspace, async (tx) => {
    if (!(await stillOpen(tx, workspace, conversation, asked, 'automatic'))) return;
    await tx.query('update agent_chats set offered_image=null,unclear=0 where conversation_id=$1', [
      conversation,
    ]);
    const [message] = await queueAnswer(tx, workspace, conversation, {
      ...{ answers: asked.id, text: copy.caption, files: [copy], introduces: false },
    });
    // The check before it leaves looks at the topic and the picture once more.
    await keepDraft(tx, workspace, {
      ...{ id: crypto.randomUUID(), conversation, by: null, answers: asked.id, message, text: copy.caption },
      ...{ language: writtenIn(copy.caption) === 'en' ? 'en' : 'ar', topicId, service: null },
      ...{ introducesAs: null, help: null, question: null, lookupMs: 0, totalMs: 0 },
      sources: [{ kind: 'image', id: image, title: copy.caption, at: new Date().toISOString(), until: null }],
    });
    await audit(tx, workspace, 'system', 'agent.answered', conversation);
  });
}

/** Brings the live chat to the one place that decides, and does what it asks for. */
const write = (workspace: string, conversation: string, mode: Mode, asked: Asked, chat: Heard | undefined) =>
  decide(
    workspace,
    { operation: 'agent', subject: conversation },
    mode,
    asked,
    { unclear: chat?.unclear ?? 0, notes: chat?.notes ?? {} },
    {
      known: () =>
        scoped('', workspace, async (tx) => ({
          facts: await factsIn(tx, conversation),
          customer: await customerOf(tx, conversation),
          approved: await approvedTopics(tx),
        })),
      offers: () =>
        offersNow(workspace, conversation).catch((error) => {
          if (error instanceof ClientError) return null;
          throw error;
        }),
      quote: async (wanted, offers) => {
        const { id, url, offer } = await quoteFor(workspace, conversation, wanted, offers?.offers);
        return { id, url, name: offer.name, amount: offer.amount, currency: offer.currency };
      },
      comparison: (language, sources, before) =>
        comparisonOf(workspace, conversation, language, sources, before),
    },
  );

/** The approved picture that compares the offers of a reply, unless this customer was asked about it or has it. */
const comparisonOf = (
  workspace: string,
  conversation: string,
  language: Language,
  sources: DraftSource[],
  compared: string[],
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
