import { audit } from './access.ts';
import type { ChannelKind } from './channels.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

export const checkSteps = ['in', 'text', 'image', 'name', 'phone', 'failure'] as const;
export type CheckStep = (typeof checkSteps)[number];
export type Surface = 'instagram' | null;

/** A website visitor is never out of reach, a text message carries no picture, and the test channel proves nothing. */
const without: Partial<Record<ChannelKind, readonly CheckStep[]>> = {
  web: ['failure'],
  sms: ['image'],
  test: checkSteps,
};
export const stepsFor = (kind: ChannelKind) => checkSteps.filter((step) => !without[kind]?.includes(step));

/** Meta and TikTok say when a message arrived. Elsewhere the word of the message server is all there is. */
const arrived = `case when h.kind in ('whatsapp','instagram','messenger','tiktok') then m.state in ('delivered','read')
  else m.state in ('sent','delivered','read') end`;
const fromStaff = `m.direction='outgoing' and not m.automated`;
/** What in the chats of channel `h` shows each step. The name can only be read by a person. */
const shown: Record<Exclude<CheckStep, 'name'>, string> = {
  in: `m.direction='incoming'`,
  text: `${fromStaff} and m.sent_from is null and m.text<>'' and ${arrived}`,
  image: `${fromStaff} and m.sent_from is null and ${arrived} and exists (select 1 from attachments f
    where f.message_id=m.id and f.media_type like 'image/%')`,
  // A number that stays in the app on its phone has to show here what is sent from that app.
  phone: `${fromStaff} and case when h.phone_use='stays' then m.sent_from='phone'
    else m.sent_from='phone' or (m.sent_from is null and m.actor is not null and ${arrived}) end`,
  failure: `m.direction='outgoing' and m.state='failed' and m.failure is not null`,
};

export type Proof = { message: string; conversation: string; at: string; failure: string | null };
export type StepState = {
  step: CheckStep;
  /** `waiting` has nothing to show yet, and `ready` has a message that a person still has to confirm. */
  state: 'passed' | 'failed' | 'ready' | 'waiting';
  proof: Proof | null;
  at: string | null;
  by: string | null;
  note: string | null;
};
export type PastCheck = {
  step: CheckStep;
  worked: boolean;
  at: string;
  by: string;
  note: string | null;
  account: string | null;
  /** Where the message that showed it is. */
  conversation: string | null;
};
export type Checklist = {
  surface: Surface;
  /** The account as customers see it. */
  account: string | null;
  steps: StepState[];
  /** When the last step passed. Null keeps the channel on Pending. */
  proven_at: string | null;
  since: string;
  /** Everything anybody wrote down, newest first, also from before the check was started again. */
  past: PastCheck[];
};

/** Column of channel `h`: from when on a check of this surface counts. */
const countsFrom = (surface: Surface) => (surface ? 'linked_checks_from' : 'checks_from');

const proofOf = async (tx: Transaction, channel: string, surface: Surface, step: CheckStep) =>
  step === 'name'
    ? null
    : ((
        await tx.query<Proof>(
          `select m.id message,c.id conversation,m.created_at at,m.failure from messages m
             join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
             join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
           where h.id=$1 and c.surface is not distinct from $2 and not m.imported and m.created_at>=h.${countsFrom(surface)}
             and ${shown[step]} order by m.created_at desc,m.id limit 1`,
          [channel, surface],
        )
      ).rows[0] ?? null);

export type Checked = {
  id: string;
  kind: ChannelKind;
  address: string | null;
  linked_id: string | null;
  linked_name: string | null;
  checks_from: string;
  linked_checks_from: string;
};
/** An Instagram account behind a Page is a channel of its own to the customer, so it is proved on its own. */
const surfacesOf = (channel: Checked): Surface[] => (channel.linked_id ? [null, 'instagram'] : [null]);
const nameOn = (channel: Checked, surface: Surface) =>
  surface ? channel.linked_name && `@${channel.linked_name}` : channel.address;

export async function checklistsFor(tx: Transaction, channel: Checked): Promise<Checklist[]> {
  const steps = stepsFor(channel.kind);
  if (!steps.length) return [];
  const { rows } = await tx.query<
    PastCheck & {
      surface: Surface;
      counts: boolean;
      message: string | null;
      seen: string;
      failure: string | null;
    }
  >(
    `select k.surface,k.step,k.worked,k.checked_at at,s.name "by",k.note,k.account,
       k.checked_at>=case when k.surface is null then h.checks_from else h.linked_checks_from end counts,
       m.id message,m.conversation_id conversation,m.created_at seen,m.failure
     from channel_checks k join channels h on (h.workspace_id,h.id)=(k.workspace_id,k.channel_id)
       left join messages m on (m.workspace_id,m.id)=(k.workspace_id,k.message_id)
       join memberships s on (s.workspace_id,s.user_id)=(k.workspace_id,k.checked_by)
     where k.channel_id=$1 order by k.checked_at desc,k.id limit 200`,
    [channel.id],
  );
  const lists: Checklist[] = [];
  for (const surface of surfacesOf(channel)) {
    const mine = rows.filter((row) => row.surface === surface);
    const account = nameOn(channel, surface) || null;
    const states: StepState[] = [];
    for (const step of steps) {
      // A name that was right says nothing about the one that customers see now.
      const last = mine.find(
        (row) =>
          row.step === step && row.counts && (step !== 'name' || !row.worked || row.account === account),
      );
      const proof: Proof | null = !last?.worked
        ? await proofOf(tx, channel.id, surface, step)
        : last.message && last.conversation
          ? { message: last.message, conversation: last.conversation, at: last.seen, failure: last.failure }
          : null;
      states.push({
        step,
        state: last ? (last.worked ? 'passed' : 'failed') : proof || step === 'name' ? 'ready' : 'waiting',
        proof,
        at: last?.at ?? null,
        by: last?.by ?? null,
        note: last?.note ?? null,
      });
    }
    const passed = states.every(({ state }) => state === 'passed');
    lists.push({
      surface,
      account,
      steps: states,
      proven_at: passed
        ? states.map(({ at }) => at!).reduce((last, at) => (new Date(at) > new Date(last) ? at : last))
        : null,
      since: surface ? channel.linked_checks_from : channel.checks_from,
      past: mine.map(({ step, worked, at, by, note, account, conversation }) => ({
        ...{ step, worked, at, by, note, account, conversation },
      })),
    });
  }
  return lists;
}

export type CheckInput = { step: CheckStep; surface: Surface; worked: boolean; note: string };

/** Keeps what a person saw. The message behind it is looked up here, so nobody can confirm what never happened. */
export async function recordCheck(
  tx: Transaction,
  workspace: string,
  actor: string,
  channel: Checked,
  { step, surface, worked, note }: CheckInput,
) {
  if (!stepsFor(channel.kind).includes(step) || !surfacesOf(channel).includes(surface))
    throw new ClientError(409, 'closed');
  if (!worked && !note) throw new ClientError(400, 'checkNote');
  const proof = await proofOf(tx, channel.id, surface, step);
  if (worked && step !== 'name' && !proof) throw new ClientError(409, 'checkNoProof');
  const account = step === 'name' ? nameOn(channel, surface) : null;
  if (worked && step === 'name' && !account) throw new ClientError(409, 'checkNoName');
  await tx.query(
    `insert into channel_checks (workspace_id,channel_id,surface,step,worked,message_id,account,note,checked_by)
     values ($1,$2,$3,$4,$5,$6,$7,nullif($8,''),$9)`,
    [workspace, channel.id, surface, step, worked, proof?.message ?? null, account, note, actor],
  );
  await audit(tx, workspace, actor, 'channel.checked', channel.id, { after: { step, worked, surface } });
}

/** The check counts from now on. What was written down before stays readable. */
export const restartChecks = (tx: Transaction, channel: string, surface: Surface) =>
  tx.query(`update channels set ${countsFrom(surface)}=clock_timestamp() where id=$1`, [channel]);
