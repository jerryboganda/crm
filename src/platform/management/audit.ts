import type { Transaction } from '../../db.ts';
import { take } from '../../limits.ts';
import { asNobody, type Actor } from './common.ts';

export type Entry = {
  actor: Actor;
  action: string;
  outcome: 'allowed' | 'denied' | 'succeeded' | 'failed' | 'blocked';
  business?: string | null;
  proposal?: string | null;
  version?: number | null;
  operation?: string | null;
  approver?: string | null;
  correlation?: string | null;
  reason?: string | null;
  /** Never a secret, a link or a full address: callers mask before they pass it. */
  before?: unknown;
  after?: unknown;
};

/** Joins the caller's transaction, so what is logged is what happened. */
export async function note(tx: Transaction, entry: Entry) {
  await tx.query(
    `insert into platform_audit (actor,actor_kind,approver,action,business,proposal_id,version,operation_id,correlation,
       outcome,reason,before,after) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      entry.actor.id,
      entry.actor.kind,
      entry.approver ?? null,
      entry.action,
      entry.business ?? null,
      entry.proposal ?? null,
      entry.version ?? null,
      entry.operation ?? null,
      entry.correlation ?? null,
      entry.outcome,
      entry.reason?.slice(0, 200) ?? null,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
    ],
  );
}

/** For a refusal, whose own transaction is rolled back. */
export async function noteRefusal(entry: Entry) {
  try {
    // Anybody can be refused as often as they like, and the record cannot be trimmed, so only so many are kept.
    const { allowed } = await take(`refusal:${entry.actor.id}`.slice(0, 200), 60, 600);
    if (!allowed) return;
    await asNobody((tx) => note(tx, entry));
  } catch (error) {
    console.error('A refusal was not recorded', error instanceof Error ? error.name : 'unknown');
  }
}

export type Line = {
  seq: number;
  at: string;
  actor: string;
  actorKind: Actor['kind'];
  approver: string | null;
  action: string;
  businessId: string | null;
  proposalId: string | null;
  version: number | null;
  operationId: string | null;
  correlationId: string | null;
  outcome: Entry['outcome'];
  reason: string | null;
  before?: unknown;
  after?: unknown;
};

export type Filter = {
  from?: string;
  to?: string;
  business?: string;
  operation?: string;
  /** Only lines that concern these businesses, for a program with a list of them. */
  only?: string[] | null;
  /** The `seq` of the last line of the page before. */
  before?: number;
  most: number;
};

export async function readAudit(tx: Transaction, filter: Filter, whole = false) {
  const { rows } = await tx.query<Line & { before: unknown; after: unknown }>(
    `select seq::int seq,at,actor,actor_kind "actorKind",approver,action,business "businessId",proposal_id "proposalId",
       version,operation_id "operationId",correlation "correlationId",outcome,reason,before,after from platform_audit
     where ($1::timestamptz is null or at>=$1) and ($2::timestamptz is null or at<$2) and ($3::uuid is null or business=$3)
       and ($4::text is null or operation_id=$4) and ($5::uuid[] is null or business=any($5)) and ($6::bigint is null or seq<$6)
     order by seq desc limit $7`,
    [
      filter.from ?? null,
      filter.to ?? null,
      filter.business ?? null,
      filter.operation ?? null,
      filter.only ?? null,
      filter.before ?? null,
      filter.most + 1,
    ],
  );
  const page = rows.slice(0, filter.most).map(({ before, after, ...line }) => ({
    ...line,
    at: new Date(line.at).toISOString(),
    ...(whole && { before, after }),
  }));
  return { events: page, next: rows.length > filter.most ? page.at(-1)!.seq : null };
}

/** The number of the first line that does not fit the chain, or nothing when the log is whole. */
export async function auditBreak(tx: Transaction) {
  const { rows } = await tx.query<{ seq: number }>('select verify_platform_audit()::int seq');
  return rows[0].seq || null;
}
