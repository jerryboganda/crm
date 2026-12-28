'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { DealRow, SalesOverview } from '../../src/sales';
import { settledStages } from '../stages';
import { OrderName } from './claims';
import { LeaveOutForm } from './deals';
import { Dialog } from './dialog';
import { NextOf, SourceOf } from './deal-facts';
import { Icon } from './icons';
import { type Loss, LossReasons, useMove } from './moves';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { Rolling } from './rolling';
import { useFormats, useWorkspace } from './session';
import { useMedia } from './sheet';
import { useReadOnly } from './support';
import { type StageChoice, useStages } from './use-stages';

const dropUnder = ({ clientX, clientY }: PointerEvent) =>
  document
    .elementsFromPoint(clientX, clientY)
    .map((element) => element.closest<HTMLElement>('[data-drop]')?.dataset.drop)
    .find(Boolean);

export function Board({ overview, stage }: { overview: SalesOverview; stage: string }) {
  const t = useText();
  const { active, run, write } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const mouse = useMedia('(pointer: fine) and (min-width: 720px)');
  const move = useMove();
  const { all, shown, targets } = useStages();
  const [held, setHeld] = useState<DealRow>();
  const [over, setOver] = useState<string>();
  const [losing, setLosing] = useState<{ deal: DealRow; to: StageChoice }>();
  const [leaving, setLeaving] = useState<DealRow>();
  const [placed, setPlaced] = useState<{ id: string; stage: string }>();
  useEffect(() => setPlaced(undefined), [overview]);

  const canMove = !readOnly && active.role !== 'finance';
  const mark = (deal: DealRow) =>
    deal.excluded ? void run(() => write({ action: 'include', opportunity: deal.id })) : setLeaving(deal);
  const place = async (deal: DealRow, to: StageChoice, loss?: Loss) => {
    if (to.kind === 'Lost' && !loss) return setLosing({ deal, to });
    setPlaced({ id: deal.id, stage: to.id });
    if (!(await move(deal.id, to.key, loss))) setPlaced(undefined);
  };
  const stageOf = (deal: DealRow) => (placed?.id === deal.id ? placed.stage : deal.stageId);
  const columns = all.filter(
    (one) =>
      (shown.includes(one) || overview.placed[one.id]) && (!stage || one.id === stage || one.kind === stage),
  );
  const allowed = held ? targets(held) : [];

  return (
    <>
      {canMove && <p className="small muted">{mouse ? t.boardHelp : t.boardHelpTouch}</p>}
      <nav className="jumps board-jumps" aria-label={t.boardStages}>
        {columns.map(({ id, name }) => (
          <a key={id} href={`#stage-${id}`}>
            <bdi>{name}</bdi> <span className="count">{count(overview.placed[id] ?? 0)}</span>
          </a>
        ))}
      </nav>
      <div className="board" role="group" aria-label={t.asBoard}>
        {columns.map((column) => {
          const { id, key, name } = column;
          const deals = overview.rows.filter((deal) => stageOf(deal) === id);
          const older = overview.rows.find((deal) => deal.stageId === id)?.more ?? 0;
          return (
            <section
              key={id}
              id={`stage-${id}`}
              className={`board-column ${over === key ? 'is-over' : ''}`}
              data-drop={allowed.includes(column) ? key : undefined}
              aria-label={name}
            >
              <h2>
                <bdi>{name}</bdi>{' '}
                <span className="muted">
                  <Rolling value={overview.placed[id] ?? 0} />
                </span>
              </h2>
              {deals.length > 0 ? (
                <ul>
                  {deals.map((deal) => (
                    <Card
                      key={deal.id}
                      deal={deal}
                      movable={canMove}
                      draggable={canMove && mouse}
                      onPlace={(to) => void place(deal, to)}
                      onMark={() => mark(deal)}
                      onHold={setHeld}
                      onOver={setOver}
                    />
                  ))}
                </ul>
              ) : (
                older === 0 && <p className="board-nothing small muted">{t.boardNothing}</p>
              )}
              {older > 0 && <p className="small muted">{fill(t.olderDeals, { count: count(older) })}</p>}
            </section>
          );
        })}
      </div>
      <AnimatePresence>
        {held && allowed.length > 0 && (
          <m.div
            className="board-tray"
            aria-hidden="true"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
          >
            {allowed.map(({ key, name }) => (
              <div key={key} data-drop={key} className={over === key ? 'is-over' : undefined}>
                {fill(t.dropHere, { stage: name })}
              </div>
            ))}
          </m.div>
        )}
      </AnimatePresence>
      {losing && (
        <Dialog title={t.markLost} onClose={() => setLosing(undefined)}>
          <p dir="auto">{losing.deal.name}</p>
          <LossReasons
            offered={losing.deal.offer !== null}
            onChoose={(loss) => {
              setLosing(undefined);
              void place(losing.deal, losing.to, loss);
            }}
          />
          <button className="quiet" onClick={() => setLosing(undefined)}>
            {t.cancel}
          </button>
        </Dialog>
      )}
      {leaving && (
        <Dialog title={t.leaveOut} onClose={() => setLeaving(undefined)}>
          <p dir="auto">{leaving.name}</p>
          <LeaveOutForm opportunity={leaving.id} onDone={() => setLeaving(undefined)} />
          <button className="quiet" onClick={() => setLeaving(undefined)}>
            {t.cancel}
          </button>
        </Dialog>
      )}
    </>
  );
}

function Card({
  deal,
  movable,
  draggable,
  onPlace,
  onMark,
  onHold,
  onOver,
}: {
  deal: DealRow;
  movable: boolean;
  draggable: boolean;
  onPlace: (stage: StageChoice) => void;
  /** Leaves the opportunity out of conversion, or counts it again. */
  onMark: () => void;
  onHold: (deal?: DealRow) => void;
  onOver: (stage?: string) => void;
}) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const dragged = useRef(false);
  const { targets, nameOf } = useStages();
  const choices = movable ? targets(deal) : [];
  const canDrag = draggable && choices.length > 0;
  const under = (event: Event) => {
    const to = dropUnder(event as PointerEvent);
    return choices.find(({ key }) => key === to);
  };
  const seesChat = active.role !== 'finance';
  return (
    <m.li
      className={`board-card ${canDrag ? 'is-loose' : ''} ${deal.excluded ? 'is-out' : ''}`}
      layout
      layoutId={`deal-${deal.id}`}
      drag={canDrag}
      dragSnapToOrigin
      whileDrag={{ scale: 1.03, zIndex: 8, boxShadow: 'var(--lift)' }}
      onDragStart={() => {
        dragged.current = true;
        onHold(deal);
      }}
      onDrag={(event) => onOver(under(event)?.key)}
      onDragEnd={(event) => {
        const to = under(event);
        onHold(undefined);
        onOver(undefined);
        if (to) onPlace(to);
        // The click that ends a drag comes after this event and must not open the conversation.
        window.setTimeout(() => (dragged.current = false));
      }}
    >
      {seesChat ? (
        <Link
          href={conversationLink(deal.conversation, 'all', deal.id)}
          prefetch={false}
          draggable={false}
          onClick={(event) => {
            if (dragged.current) event.preventDefault();
          }}
        >
          <bdi>{deal.name}</bdi>
        </Link>
      ) : (
        <strong>
          <bdi>{deal.name}</bdi>
        </strong>
      )}
      <DealWho deal={deal} />
      <DealMoney deal={deal} />
      {deal.late && <Late />}
      <DealTrail deal={deal} />
      {deal.excluded && (
        <span className="board-left">
          <LeftOut as={deal.excluded} />
          {movable && (
            <button
              className="text"
              disabled={busy}
              aria-label={`${t.countAgain}: ${deal.name}`}
              onClick={() => dragged.current || onMark()}
            >
              <Icon name="undo" size={18} />
              {t.countAgain}
            </button>
          )}
        </span>
      )}
      {choices.length > 0 ? (
        <label className="board-foot" onPointerDownCapture={(event) => event.stopPropagation()}>
          <span className="sr-only">{fill(t.moveTo, { name: deal.name })}</span>
          <select
            value=""
            disabled={busy}
            onChange={(event) => {
              const to = choices.find(({ key }) => key === event.target.value);
              if (to) onPlace(to);
              else onMark();
            }}
          >
            <option value="">{nameOf(deal.stageId, deal.stage)}</option>
            {choices.map(({ key, name }) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
            {!deal.excluded && <option value="leave-out">{t.leaveOut}</option>}
          </select>
        </label>
      ) : (
        movable &&
        !deal.excluded && (
          <div className="board-foot">
            <button
              className="text"
              disabled={busy}
              aria-label={`${t.leaveOut}: ${deal.name}`}
              onClick={onMark}
            >
              {t.leaveOut}
            </button>
          </div>
        )
      )}
    </m.li>
  );
}

/** What was paid, once anything was. Before that, what is on offer. */
export function DealMoney({ deal }: { deal: DealRow }) {
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const sums = deal.paid.length
    ? deal.paid
    : deal.amount !== null && deal.currency
      ? [{ amount: deal.amount, currency: deal.currency }]
      : [];
  return sums.length ? (
    <bdi>{sums.map(({ amount, currency }) => money(amount, currency)).join(' · ')}</bdi>
  ) : null;
}

/** Whose the order is, when that is also whose opportunity it is. The order then says it, and nothing repeats it. */
const soldByOwner = ({ order, owner }: DealRow) => !!order?.owner && order.owner === owner;

/** The customer, whose opportunity it is, and what else belongs on that line. */
export function DealWho({ deal, children }: { deal: DealRow; children?: ReactNode }) {
  const t = useText();
  const parts = [
    deal.customer && <bdi key="customer">{deal.customer}</bdi>,
    !soldByOwner(deal) && (
      <span key="owner" className={deal.owner ? undefined : 'unowned'}>
        <bdi>{deal.owner ?? t.nobody}</bdi>
      </span>
    ),
    children,
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <span className="small muted">
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at > 0 && ' · '}
          {part}
        </Fragment>
      ))}
    </span>
  );
}

/** What was paid for, where the customer came from and, while the opportunity is open, what happens next. */
export function DealTrail({ deal }: { deal: DealRow }) {
  const t = useText();
  return (
    <>
      {deal.order && (
        <span className="small muted">
          <OrderName order={deal.order} />
        </span>
      )}
      <span className="small muted">
        {t.repSource}: <SourceOf source={deal.source} />
      </span>
      {!['Lost', ...settledStages].includes(deal.stage) && (
        <span className="small muted next-step">
          <Icon name="clock" size={16} />
          <span>
            {deal.followup && <span className="sr-only">{t.dealNext}: </span>}
            <NextOf next={deal.followup} row={deal} />
          </span>
        </span>
      )}
    </>
  );
}

export function LeftOut({ as }: { as: NonNullable<DealRow['excluded']> }) {
  const t = useText();
  return <span className="small muted">{as === 'duplicate' ? t.leftOutDuplicate : t.leftOutSupport}</span>;
}

export function Late() {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <span className="small is-late late-mark">
      <Icon name="alert" size={16} />
      {active.completion_stage === 'Active' ? t.accessLate : t.deliveryLate}
    </span>
  );
}
