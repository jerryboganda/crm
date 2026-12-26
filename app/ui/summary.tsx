'use client';

import type { ConversationRecord } from '../../src/records';
import { CopyButton } from './copy-field';
import { NextOf, SourceOf } from './deal-facts';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { openKinds } from './stages';
import { useStages } from './use-stages';

/** Where the customer came from and what was agreed, for somebody who opens the chat for the first time. */
export function Summary({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { opportunities: deals, orders, tasks, heard, lastNote } = record;
  const open = deals.filter(({ stage }) => openKinds.includes(stage));
  const shown = open.length ? open : deals.slice(-1);
  const loose = tasks.find((task) => task.status === 'scheduled' && !task.opportunity_id);
  return (
    <div className="stack">
      <dl className="facts">
        {!shown.length && (
          <div className="contents">
            <dt>{t.repSource}</dt>
            <dd>
              <SourceOf source={heard[0] ?? null} />
            </dd>
          </div>
        )}
        {(loose || !shown.length) && (
          <div className="contents">
            <dt>{t.dealNext}</dt>
            <dd>
              <NextOf next={loose ? { due: loose.due_at, note: loose.note, owner: loose.owner } : null} />
            </dd>
          </div>
        )}
        <div className="contents">
          <dt>{t.summaryNote}</dt>
          <dd>
            {lastNote ? (
              <>
                <span className="kept-lines" dir="auto">
                  {lastNote.text}
                </span>
                <br />
                <span className="small muted">
                  {lastNote.author && (
                    <>
                      <bdi>{lastNote.author}</bdi>
                      {' · '}
                    </>
                  )}
                  {date(lastNote.at)}
                </span>
              </>
            ) : (
              t.summaryNoNote
            )}
          </dd>
        </div>
      </dl>
      {shown.map((deal) => (
        <Agreed
          key={deal.id}
          deal={deal}
          order={orders.filter(({ opportunity_id }) => opportunity_id === deal.id).at(-1)}
          home={record.home}
        />
      ))}
    </div>
  );
}

function Agreed({
  deal,
  order,
  home,
}: {
  deal: ConversationRecord['opportunities'][number];
  order?: ConversationRecord['orders'][number];
  home: string;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
  const stages = useStages();
  const link = order && `${home}/pay/${order.ref}`;
  return (
    <section aria-label={deal.name}>
      <h3>
        <bdi>{deal.name}</bdi>
      </h3>
      <dl className="facts">
        <div className="contents">
          <dt>{t.stage}</dt>
          <dd>{stages.nameOf(deal.stage_id, deal.stage)}</dd>
        </div>
        <div className="contents">
          <dt>{t.repSource}</dt>
          <dd>
            <SourceOf source={deal.source} />
          </dd>
        </div>
        <div className="contents">
          <dt>{t.summaryOffer}</dt>
          <dd>
            {order ? (
              <>
                <bdi>{order.name}</bdi> · <bdi>{money(order.amount, order.currency)}</bdi>
                <br />
                <span className="small muted">
                  {order.settled_at
                    ? fill(t.paidAt, { time: date(order.settled_at) })
                    : order.sent_at
                      ? fill(t.summarySent, { time: date(order.sent_at) })
                      : t.notSent}
                </span>
              </>
            ) : (
              t.summaryNoOffer
            )}
          </dd>
        </div>
        {link && order.sent_at && !order.settled_at && (
          <div className="contents">
            <dt>{t.summaryLink}</dt>
            <dd className="stack tight">
              <a href={link} target="_blank" rel="noreferrer" dir="ltr">
                {link}
              </a>
              <span className="row">
                <CopyButton value={link} name={t.summaryLink} look="quiet" />
              </span>
            </dd>
          </div>
        )}
        {openKinds.includes(deal.stage) && (
          <div className="contents">
            <dt>{t.dealNext}</dt>
            <dd>
              <NextOf next={deal.next} />
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
