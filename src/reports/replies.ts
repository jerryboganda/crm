import type { Transaction } from '../db.ts';
import { waitsOf, workingIn } from '../waits.ts';
import { facts } from './facts.ts';
import { factValues, type Period } from './filters.ts';

/** The first answer of a person to a customer, on the day on which the customer began to need one. */
export type FirstReply = {
  conversation: string;
  at: string;
  /** Null for a reply from the business phone, which names nobody. */
  staff: string | null;
  name: string | null;
  /** Working seconds since the message that needed a person, as everywhere else. */
  seconds: number;
  /** All seconds since the first thing the customer wrote, whether or not that needed a person. */
  whole: number;
  /** Working seconds since that person was given the chat. Null when it changed hands before the wait or after it. */
  held: number | null;
  set_unit: string | null;
  ad_unit: string | null;
};

/** The first replies to the waits that began in this period, within its filters. The newest stand first. */
export async function firstReplies(
  tx: Transaction,
  workspace: string,
  zone: string,
  period: Period,
): Promise<FirstReply[]> {
  const values = factValues(workspace, zone, period);
  const { rows: spans } = await tx.query<{ since: Date; upto: Date }>(
    `select $1::date::timestamp at time zone $3 since,($2::date+1)::timestamp at time zone $3 upto`,
    [period.from, period.through, zone],
  );
  const [{ since: from, upto: until }] = spans;
  const waits = (await waitsOf(tx, workspace, { from, until })).filter(
    ({ first, reply, by }) =>
      first && reply && (!period.staff || (period.staff === 'none' ? by === null : by === period.staff)),
  );
  if (!waits.length) return [];
  const { rows: chats } = await tx.query<{
    id: string;
    assigned_at: Date | null;
    set_unit: string | null;
    ad_unit: string | null;
  }>(`with ${facts} select id,assigned_at,set_unit,ad_unit from chats where id=any($11::uuid[])`, [
    ...values,
    waits.map(({ conversation }) => conversation),
  ]);
  const known = new Map(chats.map((chat) => [chat.id, chat]));
  const found = waits.flatMap((wait) => {
    const chat = known.get(wait.conversation);
    if (!chat) return [];
    const given = chat.assigned_at?.getTime() ?? 0;
    const ended = Date.parse(wait.until);
    return [{ wait, chat, given: given >= Date.parse(wait.since) && given <= ended ? given : null, ended }];
  });
  const handed = found.filter(({ given }) => given !== null);
  const times = await workingIn(
    tx,
    workspace,
    handed.map(({ given, ended }) => ({ from: given!, until: ended, ended })),
  );
  const held = new Map(handed.map(({ wait }, place) => [wait, times[place].working]));
  return found
    .map(({ wait, chat }) => ({
      conversation: wait.conversation,
      at: wait.since,
      staff: wait.by,
      name: wait.name,
      seconds: wait.working,
      whole: wait.elapsed,
      held: held.get(wait) ?? null,
      set_unit: chat.set_unit,
      ad_unit: chat.ad_unit,
    }))
    .sort((left, right) => right.at.localeCompare(left.at));
}

export function speedOf(seconds: number[]) {
  const times = [...seconds].sort((left, right) => left - right);
  const count = times.length;
  return {
    count,
    mean: count ? times.reduce((sum, one) => sum + one, 0) / count : null,
    median: count ? (times[Math.ceil(count / 2) - 1] + times[Math.floor(count / 2)]) / 2 : null,
  };
}

/** How long a customer waited for the first reply, in seconds from and up to, as the bars of the report split it. */
export const waitBands = {
  under5: [0, 300],
  under15: [300, 900],
  under60: [900, 3600],
  over60: [3600, null],
} as const;
export type WaitBand = keyof typeof waitBands;
