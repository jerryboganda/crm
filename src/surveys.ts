import type { Transaction } from './db.ts';
import { notify, supervisors } from './routing.ts';
import { ratingIn } from './stop-words.ts';

/** A number that comes later than this is about something else. */
const answerDays = 7;
/** At or below this, someone has to look at what went wrong. */
export const lowScore = 2;

export type Rating = { outreach: string; staff: string | null; score: number; needsAnswer: boolean };

/** Reads a message as the answer to our question, but only while that question is the last thing we said. */
export async function ratingFor(tx: Transaction, conversation: string, text: string): Promise<Rating | null> {
  const found = ratingIn(text);
  if (!found) return null;
  const { rows } = await tx.query<{ id: string; created_by: string | null }>(
    `select o.id,o.created_by from outreach o join messages m on (m.workspace_id,m.id)=(o.workspace_id,o.message_id)
     where o.conversation_id=$1 and o.workflow='survey' and o.state='sent' and m.state is distinct from 'failed'
       and o.settled_at>now()-interval '${answerDays} days'
       and not exists (select 1 from survey_answers a where a.outreach_id=o.id)
       and not exists (select 1 from messages l where l.conversation_id=$1 and l.direction='outgoing' and l.arrival>m.arrival)
     order by o.settled_at desc limit 1`,
    [conversation],
  );
  if (!rows[0]) return null;
  return {
    outreach: rows[0].id,
    staff: rows[0].created_by,
    score: found.score,
    needsAnswer: found.comment || found.score <= lowScore,
  };
}

export async function recordRating(
  tx: Transaction,
  workspace: string,
  conversation: string,
  message: string,
  { outreach, staff, score }: Rating,
) {
  await tx.query(
    `insert into survey_answers (workspace_id,outreach_id,conversation_id,message_id,staff_id,score)
     values ($1,$2,$3,$4,$5,$6) on conflict do nothing`,
    [workspace, outreach, conversation, message, staff, score],
  );
  if (score > lowScore) return;
  const { rows } = await tx.query<{ team_id: string | null }>(
    'select team_id from conversations where id=$1',
    [conversation],
  );
  await notify(tx, workspace, await supervisors(tx, rows[0].team_id), 'rating', conversation, message);
}
