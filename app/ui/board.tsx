'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { DealRow, SalesOverview } from '../../src/sales';
import { settledStages, stageLabels } from '../stages';
import { Dialog } from './dialog';
import { LossReasons, useMove } from './moves';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { useMedia } from './sheet';
import { useReadOnly } from './support';

/** Later stages follow offers and payments, so a person can only place a deal in one of these. */
const byHand = ['New', 'Interested', 'Lost'];
const targets = (stage: string) =>
  settledStages.includes(stage) ? [] : byHand.filter((name) => name !== stage);

const dropUnder = ({ clientX, clientY }: PointerEvent) =>
  document
    .elementsFromPoint(clientX, clientY)
    .map((element) => element.closest<HTMLElement>('[data-drop]')?.dataset.drop)
    .find(Boolean);

export function Board({ overview, stage }: { overview: SalesOverview; stage: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const mouse = useMedia('(pointer: fine) and (min-width: 720px)');
  const move = useMove();
  const [held, setHeld] = useState<DealRow>();
  const [over, setOver] = useState<string>();
  const [losing, setLosing] = useState<DealRow>();
  const [placed, setPlaced] = useState<{ id: string; stage: string }>();
  useEffect(() => setPlaced(undefined), [overview]);

  const canMove = !readOnly && active.role !== 'finance';
  const place = async (deal: DealRow, to: string, reason?: string) => {
    if (to === 'Lost' && !reason) return setLosing(deal);
    setPlaced({ id: deal.id, stage: to });
    if (!(await move(deal.id, to, reason))) setPlaced(undefined);
  };
  const stageOf = (deal: DealRow) => (placed?.id === deal.id ? placed.stage : deal.stage);
  const others = ['Active', 'Fulfilled'].filter(
    (name) => name === active.completion_stage || overview.stages[name as keyof typeof overview.stages],
  );
  const columns = ['New', 'Interested', 'Offer sent', 'Awaiting payment', 'Paid', ...others, 'Lost'].filter(
    (name) => !stage || name === stage,
  );
  const allowed = held ? targets(held.stage) : [];

  return (
    <>
      {canMove && <p className="small muted">{mouse ? t.boardHelp : t.boardHelpTouch}</p>}
      <div className="board" role="group" aria-label={t.asBoard} tabIndex={mouse ? undefined : 0}>
        {columns.map((name) => {
          const deals = overview.rows.filter((deal) => stageOf(deal) === name);
          const older = overview.rows.find((deal) => deal.stage === name)?.more ?? 0;
          return (
            <section
              key={name}
              className={`board-column ${over === name ? 'is-over' : ''}`}
              data-drop={allowed.includes(name) ? name : undefined}
              aria-label={t[stageLabels[name]]}
            >
              <h2>
                {t[stageLabels[name]]}{' '}
                <span className="muted">
                  {count(overview.stages[name as keyof typeof overview.stages] ?? 0)}
                </span>
              </h2>
              <ul>
                {deals.map((deal) => (
                  <Card
                    key={deal.id}
                    deal={deal}
                    movable={canMove}
                    draggable={canMove && mouse}
                    onPlace={(to) => void place(deal, to)}
                    onHold={setHeld}
                    onOver={setOver}
                  />
                ))}
              </ul>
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
            {allowed.map((name) => (
              <div key={name} data-drop={name} className={over === name ? 'is-over' : undefined}>
                {fill(t.dropHere, { stage: t[stageLabels[name]] })}
              </div>
            ))}
          </m.div>
        )}
      </AnimatePresence>
      {losing && (
        <Dialog title={t.markLost} onClose={() => setLosing(undefined)}>
          <p dir="auto">{losing.name}</p>
          <LossReasons
            onChoose={(reason) => {
              setLosing(undefined);
              void place(losing, 'Lost', reason);
            }}
          />
          <button className="quiet" onClick={() => setLosing(undefined)}>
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
  onHold,
  onOver,
}: {
  deal: DealRow;
  movable: boolean;
  draggable: boolean;
  onPlace: (stage: string) => void;
  onHold: (deal?: DealRow) => void;
  onOver: (stage?: string) => void;
}) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const dragged = useRef(false);
  const choices = movable ? targets(deal.stage) : [];
  const canDrag = draggable && choices.length > 0;
  const seesChat = active.role !== 'finance';
  return (
    <m.li
      className={`board-card ${canDrag ? 'is-loose' : ''}`}
      layout
      layoutId={`deal-${deal.id}`}
      drag={canDrag}
      dragSnapToOrigin
      whileDrag={{ scale: 1.03, zIndex: 8, boxShadow: '0 12px 32px rgb(5 20 16 / 0.22)' }}
      onDragStart={() => {
        dragged.current = true;
        onHold(deal);
      }}
      onDrag={(event) => {
        const to = dropUnder(event as PointerEvent);
        onOver(to && choices.includes(to) ? to : undefined);
      }}
      onDragEnd={(event) => {
        const to = dropUnder(event as PointerEvent);
        onHold(undefined);
        onOver(undefined);
        if (to && choices.includes(to)) onPlace(to);
        // The click that ends a drag comes after this event and must not open the conversation.
        window.setTimeout(() => (dragged.current = false));
      }}
    >
      {seesChat ? (
        <Link
          href={conversationLink(deal.conversation, 'all', deal.id)}
          prefetch={false}
          draggable={false}
          dir="auto"
          onClick={(event) => {
            if (dragged.current) event.preventDefault();
          }}
        >
          {deal.name}
        </Link>
      ) : (
        <strong dir="auto">{deal.name}</strong>
      )}
      {deal.customer && (
        <span className="small muted" dir="auto">
          {deal.customer}
        </span>
      )}
      <DealMoney deal={deal} />
      {deal.late && <Late />}
      <span className={`small ${deal.owner ? 'muted' : 'unowned'}`} dir="auto">
        {deal.owner ?? t.nobody}
      </span>
      {choices.length > 0 && (
        <label onPointerDownCapture={(event) => event.stopPropagation()}>
          <span className="sr-only">{fill(t.moveTo, { name: deal.name })}</span>
          <select value={deal.stage} disabled={busy} onChange={(event) => onPlace(event.target.value)}>
            <option value={deal.stage}>{t[stageLabels[deal.stage]]}</option>
            {choices.map((name) => (
              <option key={name} value={name}>
                {t[stageLabels[name]]}
              </option>
            ))}
          </select>
        </label>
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

export function Late() {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <span className="small is-late">
      {active.completion_stage === 'Active' ? t.accessLate : t.deliveryLate}
    </span>
  );
}
