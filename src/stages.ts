import { z } from 'zod';
import { audit, auditAll, inScope, requireLead } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { stages as kinds } from './inbox.ts';
import { stopOutreach } from './outreach-stop.ts';

export type StageKind = (typeof kinds)[number];
/** Stages a business may add, hide and put in its own order. Payments, deliveries and a lost sale decide the rest. */
const openKinds = ['New', 'Interested', 'Offer sent', 'Awaiting payment'] as const;
const isOpen = (kind: string) => (openKinds as readonly string[]).includes(kind);

export type SalesStage = {
  id: string;
  /** What the stage means to this app. The business can change every word but not this. */
  kind: StageKind;
  en: string;
  ar: string;
  nextEn: string | null;
  nextAr: string | null;
  hidden: boolean;
};
export type StageSettings = { mayEdit: boolean; stages: (SalesStage & { deals: number })[] };

const fields = `s.id,s.kind,s.name_en en,s.name_ar ar,s.next_action_en "nextEn",s.next_action_ar "nextAr",
  s.hidden_at is not null hidden`;

export const listStages = async (tx: Transaction) =>
  (await tx.query<SalesStage>(`select ${fields} from sales_stages s order by s.position,s.id`)).rows;

/** An offer or a payment link that was sent fills Offer sent and Payment due, so nobody moves a deal there by hand. */
const byHand = (from: string, to: string) =>
  to === 'New' || to === 'Interested' || to === 'Lost' || (to === from && isOpen(to));

/** A stage in use, by its id or its kind, and `first` when it is one of them. Nobody can hide it until this ends. */
export async function stageInUse(tx: Transaction, asked: string, first?: string) {
  const { rows } = await tx.query<{ id: string; kind: StageKind }>(
    `select id,kind from sales_stages where (id::text=$1 or kind=$1) and hidden_at is null
     order by id=$2 desc nulls last,position,id limit 1 for share`,
    [asked, first ?? null],
  );
  if (!rows[0]) throw new ClientError(409, 'stageHidden');
  return rows[0];
}

/** The stage a person asked for, once it is sure that a person may put this deal there. */
export async function stageByHand(tx: Transaction, asked: string, now: { stage: string; stage_id: string }) {
  const stage = await stageInUse(tx, asked, now.stage_id);
  if (!byHand(now.stage, stage.kind)) throw new ClientError(409, 'stageTarget');
  return stage;
}

const word = z.string().trim().min(1).max(60);
const step = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .transform((text) => text || null);
const words = { en: word, ar: word, nextEn: step, nextAr: step };
export const stageAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), kind: z.enum(openKinds), ...words }).strict(),
  z.object({ action: z.literal('save'), id: uuid, ...words }).strict(),
  z.object({ action: z.literal('order'), stages: uuid.array().min(1).max(100) }).strict(),
  z.object({ action: z.literal('hide'), id: uuid, to: uuid.optional() }).strict(),
  z.object({ action: z.literal('show'), id: uuid }).strict(),
]);
type StageAction = z.infer<typeof stageAction>;

const most = 24;

const inOrder = (tx: Transaction, ids: string[]) =>
  tx.query(
    `update sales_stages s set position=o.place from unnest($1::uuid[]) with ordinality o(id,place)
     where s.id=o.id and s.position<>o.place`,
    [ids],
  );

/** Beside the others of its kind, or where that kind usually stands when it is the only one. */
function withStage(open: SalesStage[], added: Pick<SalesStage, 'id' | 'kind'>) {
  const rank = ({ kind }: Pick<SalesStage, 'kind'>) => kinds.indexOf(kind);
  const others = open.filter(({ id, hidden }) => id !== added.id && !hidden);
  const same = others.findLastIndex(({ kind }) => kind === added.kind);
  const at = same >= 0 ? same : others.findLastIndex((stage) => rank(stage) < rank(added));
  return [
    ...others.slice(0, at + 1).map(({ id }) => id),
    added.id,
    ...others.slice(at + 1).map(({ id }) => id),
    ...open.filter(({ id, hidden }) => hidden && id !== added.id).map(({ id }) => id),
  ];
}

const freeName = async (tx: Transaction, id: string, { en, ar }: { en: string; ar: string }) => {
  const taken = await tx.query(
    'select 1 from sales_stages where id<>$1 and (lower(name_en)=lower($2) or lower(name_ar)=lower($3)) limit 1',
    [id, en, ar],
  );
  if (taken.rows.length) throw new ClientError(409, 'stageNameTaken');
};

async function hide(
  tx: Transaction,
  workspace: string,
  actor: string,
  all: SalesStage[],
  { id, to }: Extract<StageAction, { action: 'hide' }>,
) {
  const stage = all.find((one) => one.id === id)!;
  if (stage.hidden) return;
  // This app puts deals in these stages by itself, so one of each has to stay. Interested is only ever chosen by hand.
  if (
    stage.kind !== 'Interested' &&
    !all.some((one) => one.id !== id && one.kind === stage.kind && !one.hidden)
  )
    throw new ClientError(409, 'stageNeeded');
  const target = all.find((one) => one.id === to);
  if (to && !target) throw new ClientError(404, 'missing');
  if (
    target &&
    (target.id === id || target.hidden || !isOpen(target.kind) || !byHand(stage.kind, target.kind))
  )
    throw new ClientError(409, 'stageTarget');
  // Waits for whoever is putting a deal here, and makes the next one wait for this.
  await tx.query('select 1 from sales_stages where id=$1 for update', [id]);
  const { rows } = await tx.query<{ id: string }>(
    'select id from opportunities where stage_id=$1 order by id for update',
    [id],
  );
  if (rows.length && !target) throw new ClientError(409, 'stageHoldsDeals');
  await tx.query('update sales_stages set hidden_at=now() where id=$1', [id]);
  if (target && rows.length) {
    const moved = rows.map((deal) => deal.id);
    await tx.query('update opportunities set stage=$2,stage_id=$3 where id=any($1::uuid[])', [
      moved,
      target.kind,
      target.id,
    ]);
    if (target.kind !== stage.kind)
      await stopOutreach(tx, { opportunities: moved }, 'movedOn', { automaticOnly: true });
    const detail = {
      before: { stage: stage.kind, stageId: id },
      after: { stage: target.kind, stageId: target.id },
    };
    await auditAll(
      tx,
      workspace,
      actor,
      'opportunity.moved',
      moved.map((subject) => ({ subject, detail })),
    );
  }
  await audit(tx, workspace, actor, 'stage.hidden', id, { after: { deals: rows.length } });
}

export async function change(tx: Transaction, workspace: string, actor: string, action: StageAction) {
  // One change at a time, or two people could each hide the last stage that the other left.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,53053))', [workspace]);
  const all = await listStages(tx);
  const open = all.filter(({ kind }) => isOpen(kind));
  if (action.action === 'order') {
    const now = open.filter(({ hidden }) => !hidden).map(({ id }) => id);
    if (`${[...now].sort()}` !== `${[...action.stages].sort()}`) throw new ClientError(409, 'stagesChanged');
    await inOrder(tx, [...action.stages, ...open.filter(({ hidden }) => hidden).map(({ id }) => id)]);
    return audit(tx, workspace, actor, 'stage.ordered', workspace);
  }
  if (action.action === 'add') {
    if (all.length >= most) throw new ClientError(409, 'stageLimit');
    const id = crypto.randomUUID();
    await freeName(tx, id, action);
    await tx.query(
      `insert into sales_stages (workspace_id,id,kind,name_en,name_ar,position,next_action_en,next_action_ar)
       values ($1,$2,$3,$4,$5,0,$6,$7)`,
      [workspace, id, action.kind, action.en, action.ar, action.nextEn, action.nextAr],
    );
    await inOrder(tx, withStage(open, { id, kind: action.kind }));
    return audit(tx, workspace, actor, 'stage.added', id, {
      after: { kind: action.kind, en: action.en, ar: action.ar },
    });
  }
  const stage = all.find(({ id }) => id === action.id);
  if (!stage) throw new ClientError(404, 'missing');
  if (action.action === 'save') {
    await freeName(tx, stage.id, action);
    await tx.query(
      'update sales_stages set name_en=$2,name_ar=$3,next_action_en=$4,next_action_ar=$5 where id=$1',
      [stage.id, action.en, action.ar, action.nextEn, action.nextAr],
    );
    return audit(tx, workspace, actor, 'stage.renamed', stage.id, {
      before: { en: stage.en, ar: stage.ar, nextEn: stage.nextEn, nextAr: stage.nextAr },
      after: { en: action.en, ar: action.ar, nextEn: action.nextEn, nextAr: action.nextAr },
    });
  }
  if (!isOpen(stage.kind)) throw new ClientError(409, 'stageFixed');
  if (action.action === 'hide') return hide(tx, workspace, actor, all, action);
  if (!stage.hidden) return;
  await tx.query('update sales_stages set hidden_at=null where id=$1', [stage.id]);
  await inOrder(tx, withStage(open, stage));
  await audit(tx, workspace, actor, 'stage.shown', stage.id);
}

/** Reads the stages with how many deals each holds, after making one change when there is one to make. */
export function salesStages(actor: string, workspace: string, action?: StageAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<StageSettings> => {
      const { mayEdit } = await requireLead(tx, workspace, actor);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await change(tx, workspace, actor, action);
      }
      const { rows } = await tx.query<StageSettings['stages'][number]>(
        `select ${fields},(select count(*)::int from opportunities p join conversations c
             on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
           where (p.workspace_id,p.stage_id)=(s.workspace_id,s.id) and ${inScope('c')}) deals
         from sales_stages s order by s.position,s.id`,
      );
      return { mayEdit, stages: rows };
    },
    action ? `stages.${action.action}` : 'stages.view',
  );
}
