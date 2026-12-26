import { createHash } from 'node:crypto';
import { scoped } from '../db.ts';
import { ClientError } from '../http.ts';
import { languageOf } from '../inbound.ts';
import type { Job } from '../jobs.ts';
import { namesIn, recentLines } from './drafts.ts';
import { closest } from './answers.ts';
import { type Evidence, evidenceAt } from './evidence.ts';
import { featureRow, featureUsability } from './features.ts';
import { ask, settingsOf } from './gateway.ts';
import { sharesOf } from '../quality.ts';
import { byPerson } from '../trail.ts';
import { addressesAt, checkLinks, linksUsed } from './links.ts';
import { checkClaims, checkFigures, type Finding, merge, type Reply } from './judge.ts';
import { figuresIn } from './text.ts';

const passing = ['aiTimeout', 'aiUnavailable', 'aiBusy'];
const tries = 4;
/** How many of the facts that a reply was compared with are written down beside it. Its approved links come on top. */
const mostKept = 20;

/** The same reply is always in or out, or a second try would change which ones the AI service reads. */
const picked = (id: string, share: number) =>
  createHash('sha256').update(id).digest().readUInt32BE(0) % 100 < share;

type Piece = { text: string; heard: boolean };

/**
 * Compares one sent reply with what was true when it left. It never changes the reply or writes to the customer.
 * Findings about words nobody has listened to are marked, and cannot be confirmed until someone has.
 */
export async function checkReply({ workspace_id: workspace, subject: id, attempts }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const settings = await settingsOf(tx);
    const feature = await featureRow(tx, 'check_reply');
    let checks: 'off' | 'silent' | 'on' = 'off';
    if (feature.enabled) {
      if (feature.source === 'provision') {
        checks = settings && !settings.paused_at ? (feature.mode ?? 'silent') : 'off';
      } else {
        const state = await featureUsability(tx, feature);
        checks = state.reason === 'aiPaused' || state.reason === 'aiOff' ? 'off' : (feature.mode ?? 'silent');
      }
    }
    const { rows } = await tx.query<{
      conversation_id: string;
      actor: string | null;
      text: string;
      created_at: Date;
      drawn: boolean;
      voices: { id: string; text: string | null; confirmed: boolean; failure: string | null }[];
    }>(
      `select m.conversation_id,m.actor,m.text,m.created_at,k.drawn_at is not null drawn,coalesce((select json_agg(json_build_object('id',a.id,
           'text',t.text,'confirmed',t.confirmed_at is not null,'failure',coalesce(t.failure,a.failure)) order by a.created_at,a.id)
         from attachments a left join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id)
         where a.message_id=m.id and a.voice),'[]') voices
       from messages m left join message_checks k on (k.workspace_id,k.message_id)=(m.workspace_id,m.id)
       where m.id=$1 and m.direction='outgoing' and (${byPerson('m')} or m.by_ai and k.drawn_at is not null)
         and not m.imported and (m.state is null or m.state in ('sent','delivered','read'))`,
      [id],
    );
    const message = rows[0];
    if (!message || (checks === 'off' && !message.drawn)) return null;
    const lines = await recentLines(tx, message.conversation_id, 8, id);
    return {
      ...message,
      checks,
      addresses: await addressesAt(tx, message.conversation_id, message.created_at.toISOString()),
      read: picked(id, (await sharesOf(tx)).checkShare),
      names: await namesIn(tx, message.conversation_id),
      before: lines.slice(0, -1).map(({ from, text }) => ({ from, text })),
    };
  });
  if (!work) return;
  const { voices, conversation_id: conversation, addresses, checks } = work;
  const at = work.created_at.toISOString();
  const pieces: Piece[] = [
    ...(work.text ? [{ text: work.text, heard: true }] : []),
    ...voices.flatMap(({ text, confirmed }) => (text ? [{ text, heard: confirmed }] : [])),
  ];
  const unheard = voices.filter(({ text }) => !text);
  const language = languageOf(pieces.map(({ text }) => text).join(' '));
  let reason = unheard.length
    ? unheard.some(({ failure }) => failure)
      ? 'noTranscript'
      : 'waitingTranscript'
    : null;
  const findings: (Finding & { needs_listening: boolean })[] = [];
  let service: string | null = null;
  let compared: Evidence[] = [];
  if (pieces.length) {
    const { facts, pricesKnown } = await evidenceAt(workspace, conversation, at);
    const said = pieces.map(({ text }) => text).join('\n');
    compared = closest(facts, said, ({ title, body }) => `${title}\n${body}`, 12_000).slice(0, mostKept);
    if (addresses) compared.push(...linksUsed(said, addresses));
    for (const { text, heard } of checks === 'off' ? [] : pieces) {
      const reply: Reply = {
        text,
        language: languageOf(text) ?? 'en',
        before: work.before,
        facts,
        names: work.names,
      };
      const own: Finding[] = [];
      if (pricesKnown) own.push(...checkFigures(reply));
      else if (figuresIn(text).length) reason ??= 'pricesUnknown';
      if (!work.read) reason ??= 'outsideShare';
      else
        try {
          const claims = await checkClaims(reply, async (question) => {
            const { value, service: used } = await ask(
              workspace,
              { feature: 'check_reply', operation: 'check', subject: id, timeout: 60_000 },
              question,
            );
            service = used;
            return value;
          });
          own.push(...claims);
        } catch (error) {
          if (!(error instanceof ClientError)) throw error;
          if (passing.includes(error.code) && attempts < tries) throw error;
          reason = error.code;
        }
      const links = addresses ? checkLinks(text, addresses) : [];
      findings.push(...[...merge(own), ...links].map((finding) => ({ ...finding, needs_listening: !heard })));
    }
  }
  const seen = JSON.stringify(compared.map(({ id: _, source, ...fact }) => ({ ...fact, ...source })));
  // A drawn reply gets its facts even when nothing is checked, so whoever reviews it sees what was true.
  if (checks === 'off')
    return void (await scoped('', workspace, (tx) =>
      tx.query(
        'update message_checks set compared=$2,medium=$3,language=$4,checked_at=clock_timestamp() where message_id=$1',
        [id, seen, voices.length ? 'voice' : 'text', language],
      ),
    ));
  const state = !pieces.length ? 'waiting' : reason ? 'partial' : 'done';
  await scoped('', workspace, async (tx) => {
    // A supervisor may be deciding about this reply right now.
    await tx.query('select 1 from message_checks where message_id=$1 for update', [id]);
    // Nobody has judged these yet, so a fresh look replaces them. Decided ones stay as they were decided.
    await tx.query(
      "delete from reviews where message_id=$1 and state='open' and found_by<>'person' and not exists (select 1 from review_decisions d where d.review_id=reviews.id)",
      [id],
    );
    for (const finding of findings)
      await tx.query(
        `insert into reviews (workspace_id,id,message_id,conversation_id,category,excerpt,evidence,problem,correction,
           confidence,needs_listening,silent,found_by,service_id)
         select $1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13
         where not exists (select 1 from reviews where message_id=$2 and category=$4 and excerpt=$5)`,
        [
          workspace,
          id,
          conversation,
          finding.category,
          finding.excerpt.slice(0, 1000),
          JSON.stringify(finding.evidence.slice(0, 6)),
          finding.problem,
          finding.correction,
          finding.confidence,
          finding.needs_listening,
          checks === 'silent',
          finding.found_by,
          finding.found_by === 'ai' ? service : null,
        ],
      );
    if (pieces.every(({ heard }) => heard) && !unheard.length)
      await tx.query('update reviews set needs_listening=false where message_id=$1 and needs_listening', [
        id,
      ]);
    await tx.query(
      `insert into message_checks (workspace_id,message_id,conversation_id,staff_id,medium,language,sent_at,state,reason,silent,service_id,compared)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       on conflict (workspace_id,message_id) do update set state=excluded.state,reason=excluded.reason,language=excluded.language,
         medium=excluded.medium,
         silent=message_checks.silent and excluded.silent,service_id=excluded.service_id,compared=excluded.compared,checked_at=clock_timestamp()`,
      [
        workspace,
        id,
        conversation,
        work.actor,
        voices.length ? 'voice' : 'text',
        language,
        at,
        state,
        reason,
        checks === 'silent',
        service,
        seen,
      ],
    );
  });
}
