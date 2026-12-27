import { z } from 'zod';
import { audit, membership, requireConversation, worksInbox } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { enqueue, type Job } from '../jobs.ts';
import { limit } from '../limits.ts';
import { objectStore } from '../object-store.ts';
import { byPerson } from '../trail.ts';
import { featureRow, featureUsability } from './features.ts';
import { AiFailure, listen } from './gateway.ts';
import { figuresIn, namesMoney, plainDigits, plainWords } from './text.ts';

export const transcriptAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('transcribe'), file: uuid }),
  /** Saving the words is also saying they were listened to. */
  z.object({
    action: z.literal('save-transcript'),
    file: uuid,
    text: z.string().trim().min(1).max(20_000),
  }),
]);
export type Unclear = { text: string; why: 'number' | 'name' | 'guess' };
export type Transcript = {
  text: string | null;
  language: 'en' | 'ar' | 'mixed' | null;
  /** True while nobody has compared the machine's words with the recording. */
  machine: boolean;
  unclear: Unclear[];
  failure: string | null;
  confirmed_by: string | null;
};

const spoken = (text: string) => {
  const arabic = (text.match(/\p{Script=Arabic}+/gu) ?? []).length;
  const latin = (text.match(/\p{Script=Latin}+/gu) ?? []).length;
  if (!arabic && !latin) return null;
  if (Math.min(arabic, latin) >= Math.max(2, (arabic + latin) * 0.2)) return 'mixed';
  return arabic >= latin ? 'ar' : 'en';
};

/** How many single letters differ, giving up once it passes `most`. */
function apart(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * What a person should listen to before anyone relies on it. No service reports its doubts in the same way, so every
 * figure counts, and so does a word that is almost the name of something the business sells.
 */
export function unclearIn(text: string, names: string[]): Unclear[] {
  const found: Unclear[] = figuresIn(text).map(({ excerpt }) => ({ text: excerpt, why: 'number' }));
  for (const [number] of plainDigits(text).matchAll(/\d+(?:[.,:/-]\d+)*/g))
    if (!found.some((one) => plainDigits(one.text).includes(number)))
      found.push({ text: number, why: 'number' });
  if (!found.some(({ why }) => why === 'number') && namesMoney(text)) {
    const sentence = text.split(/(?<=[.!?؟\n])/).find((part) => namesMoney(part));
    if (sentence) found.push({ text: sentence.trim().slice(0, 200), why: 'number' });
  }
  const known = new Set(
    names.flatMap((name) => plainWords(name).split(' ')).filter((word) => word.length >= 5),
  );
  for (const [word] of text.matchAll(/[\p{L}]{5,}/gu)) {
    const plain = plainWords(word);
    if (known.has(plain)) continue;
    const near = [...known].some(
      (name) => apart(plain, name, name.length > 7 ? 2 : 1) <= (name.length > 7 ? 2 : 1),
    );
    if (near && !found.some((one) => one.text === word)) found.push({ text: word, why: 'name' });
  }
  return found.slice(0, 60);
}

const productNames = async (tx: Transaction) =>
  (
    await tx.query<{ name: string }>(
      'select name from products where active order by updated_at desc,id limit 200',
    )
  ).rows.map(({ name }) => name);

/** Trying again soon may work. Anything else waits for a person, who can always write the words down. */
const passing = ['aiTimeout', 'aiUnavailable', 'aiBusy'];
const switchedOff = ['aiOff', 'aiPaused', 'aiNotConnected'];
const tries = 4;

const queueCheck = async (tx: Transaction, workspace: string, file: string) => {
  const { rows } = await tx.query<{ id: string }>(
    `select m.id from attachments a join messages m on (m.workspace_id,m.id)=(a.workspace_id,a.message_id)
       left join ai_settings s on s.workspace_id=m.workspace_id
       left join message_checks k on (k.workspace_id,k.message_id)=(m.workspace_id,m.id)
     where a.id=$1 and m.direction='outgoing' and not m.imported
       and (k.drawn_at is not null or ${byPerson('m')} and s.checks<>'off')
       and (m.state is null or m.state in ('sent','delivered','read'))`,
    [file],
  );
  if (rows[0]) await enqueue(tx, workspace, 'reply.check', rows[0].id);
};

export async function transcribeVoice({ workspace_id: workspace, subject: id, attempts }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ conversation_id: string; byte_count: number }>(
      `select a.conversation_id,a.byte_count from attachments a where a.id=$1 and a.ready_at is not null
         and not exists (select 1 from transcripts t where t.attachment_id=a.id and t.text is not null)`,
      [id],
    );
    return rows[0] && { ...rows[0], names: await productNames(tx) };
  });
  if (!work) return;
  const bytes = await objectStore().get(`${workspace}/${id}`, work.byte_count);
  let heard;
  try {
    heard = await listen(workspace, id, new Uint8Array(bytes), work.names);
    if (!heard.text) throw new AiFailure('aiNoWords');
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    if (switchedOff.includes(error.code)) return;
    if (passing.includes(error.code) && attempts < tries) throw error;
    await scoped('', workspace, async (tx) => {
      await tx.query(
        `insert into transcripts (workspace_id,attachment_id,conversation_id,failure) values ($1,$2,$3,$4)
         on conflict (workspace_id,attachment_id) do update set failure=excluded.failure,updated_at=now()
         where transcripts.text is null`,
        [workspace, id, work.conversation_id, error.code],
      );
      await queueCheck(tx, workspace, id);
    });
    return;
  }
  const { text, seconds, service, guessed } = heard;
  await scoped('', workspace, async (tx) => {
    await tx.query(
      `insert into transcripts (workspace_id,attachment_id,conversation_id,service_id,machine_text,text,language,seconds,unclear)
       values ($1,$2,$3,$4,$5,$5,$6,$7,$8)
       on conflict (workspace_id,attachment_id) do update set service_id=excluded.service_id,machine_text=excluded.machine_text,
         text=excluded.text,language=excluded.language,seconds=excluded.seconds,unclear=excluded.unclear,failure=null,updated_at=now()
       where transcripts.confirmed_at is null`,
      [
        workspace,
        id,
        work.conversation_id,
        service,
        text.slice(0, 20_000),
        spoken(text),
        seconds,
        JSON.stringify([
          ...(guessed ? [{ text: text.slice(0, 200), why: 'guess' as const }] : []),
          ...unclearIn(text, work.names),
        ]),
      ],
    );
    await queueCheck(tx, workspace, id);
  });
}

export async function actTranscript(
  actor: string,
  workspace: string,
  action: z.infer<typeof transcriptAction>,
) {
  uuid.parse(workspace);
  if (action.action === 'transcribe') await limit('draft', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ conversation_id: string; sound: boolean }>(
        `select conversation_id,ready_at is not null and media_type ~ '^(audio|video)/' sound from attachments where id=$1`,
        [action.file],
      );
      if (!rows[0]) throw new ClientError(404, 'missing', { subject: action.file });
      await requireConversation(tx, rows[0].conversation_id);
      if (!rows[0].sound) throw new ClientError(409, 'notSound');
      if (action.action === 'transcribe') {
        const state = await featureUsability(tx, await featureRow(tx, 'transcribe_voice'));
        if (!state.usable) throw new ClientError(409, state.reason ?? 'aiOff');
        await tx.query(
          'update transcripts set failure=null,updated_at=now() where attachment_id=$1 and text is null',
          [action.file],
        );
        await enqueue(tx, workspace, 'voice.transcribe', action.file);
        return { id: action.file };
      }
      await tx.query(
        `insert into transcripts (workspace_id,attachment_id,conversation_id,text,language,confirmed_by,confirmed_at)
         values ($1,$2,$3,$4,$5,$6,now())
         on conflict (workspace_id,attachment_id) do update set text=excluded.text,language=excluded.language,
           confirmed_by=excluded.confirmed_by,confirmed_at=now(),unclear='[]',failure=null,updated_at=now()`,
        [workspace, action.file, rows[0].conversation_id, action.text, spoken(action.text), actor],
      );
      await queueCheck(tx, workspace, action.file);
      await audit(tx, workspace, actor, 'transcript.confirmed', action.file);
      return { id: action.file };
    },
    `ai.${action.action}`,
  );
}
