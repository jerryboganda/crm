'use client';

import { useState } from 'react';
import type { HandoverReason } from '../../src/ai/handover-reasons';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import { NotedFacts } from './agent-notes';
import { Fold } from './fold';
import { Icon } from './icons';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';

type Label = keyof typeof en;
type Agent = NonNullable<ConversationRecord['agent']>;

const reasons: Record<HandoverReason, Label> = {
  asked: 'whyAsked',
  trouble: 'whyTrouble',
  payment: 'whyPayment',
  total: 'whyTotal',
  unsuited: 'whyUnsuited',
  topic: 'whyTopic',
  notApproved: 'whyNotApproved',
  unclear: 'whyUnclear',
  file: 'whyFile',
  voice: 'whyVoice',
  caseOpen: 'whyCaseOpen',
  optedOut: 'whyOptedOut',
  tooMany: 'whyTooMany',
  service: 'whyService',
  tooLate: 'whyTooLate',
  notSent: 'whyNotSent',
  late: 'whyMessageLate',
  off: 'whyOff',
  price: 'helpPrice',
  policy: 'helpPolicy',
  decision: 'helpDecision',
  draftRefused: 'whyRuleBroken',
  chooseAccount: 'helpAccount',
  pricesUnavailable: 'helpNoPrices',
  conflict: 'helpConflict',
  expired: 'helpExpired',
  noPicture: 'helpNoPicture',
  noLink: 'helpNoLink',
};
export const reasonWords = (reason: string): Label => reasons[reason as HandoverReason] ?? 'helpDecision';

/** What to do first, where the reason alone does not say it. */
const steps: Partial<Record<HandoverReason, Label>> = {
  asked: 'nextAnswer',
  trouble: 'nextCase',
  payment: 'nextPayment',
  total: 'nextTotal',
  unsuited: 'nextUnsuited',
  caseOpen: 'nextCase',
  optedOut: 'nextOptedOut',
  file: 'nextFile',
  voice: 'nextVoice',
};

/** Said beside the name: the agent answers, or it is paused and the customer needs a person. */
export function AgentState({ agent }: { agent: ConversationRecord['agent'] }) {
  const t = useText();
  if (!agent?.answers && !agent?.stopped) return null;
  // Paused means that a person has to write, so it does not stand back like the facts around it.
  return (
    <span key={String(agent.answers)} className={`agent-state small${agent.answers ? ' muted' : ''}`}>
      <Icon name={agent.answers ? 'draft' : 'user'} size={18} />
      <span>{agent.answers ? t.agentAnswers : t.agentPaused}</span>
    </span>
  );
}

/** The handovers that somebody folded away. A later one in the same chat has another time, so it opens again. */
const folded = new Set<string>();

/** What the agent knows, right above the reply, until a person has written to the customer. */
export function HandedOver({ record: { agent, conversation } }: { record: ConversationRecord }) {
  const handover = agent?.handover;
  if (!handover?.fresh) return null;
  const key = `${conversation.id}:${handover.at}`;
  return <FreshHandover key={key} id={key} chat={conversation.id} handover={handover} />;
}

function FreshHandover({
  id,
  chat,
  handover,
}: {
  id: string;
  chat: string;
  handover: NonNullable<Agent['handover']>;
}) {
  const t = useText();
  const [open] = useState(() => !folded.has(id));
  return (
    <details
      className="handover is-fresh"
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open) folded.delete(id);
        else folded.add(id);
      }}
    >
      <summary>{t.agentHandedOver}</summary>
      <Summary chat={chat} handover={handover} />
    </details>
  );
}

/** The agent's part in this chat: whether it answers, what it told the team, and the way to start it again. */
export function AgentPart({ record, readOnly }: { record: ConversationRecord; readOnly: boolean }) {
  const t = useText();
  const { busy, run, write, notify } = useWorkspace();
  const { agent, conversation } = record;
  if (!agent || (!agent.answers && !agent.stopped && !agent.handover)) return null;
  const { answers, handover, mayRestart } = agent;
  return (
    <section>
      <h3>{t.agentPart}</h3>
      <p>{answers ? t.agentAnswersHelp : t.agentStopped}</p>
      {handover && !handover.fresh && (
        <Fold look="text" icon="chevron" label={t.agentLastHandover}>
          <Summary chat={conversation.id} handover={handover} />
        </Fold>
      )}
      {mayRestart && !readOnly && (
        <>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await write({ action: 'restart-agent', conversation: conversation.id });
                notify('agentRestarted');
              })
            }
          >
            <Icon name="refresh" size={20} />
            {t.agentRestart}
          </button>
          <p className="hint">{t.agentRestartHelp}</p>
        </>
      )}
    </section>
  );
}

function Summary({
  chat,
  handover: { reason, at, summary },
}: {
  chat: string;
  handover: NonNullable<Agent['handover']>;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const next = steps[reason as HandoverReason];
  const { asked, toSettle } = summary;
  return (
    <dl className="handover-facts">
      <div className="handover-next">
        <dt>{t.agentNext}</dt>
        <dd>
          <bdi>{toSettle || t[next ?? 'nextAnswer']}</bdi>
        </dd>
      </div>
      {asked && (
        <div className="handover-asked">
          <dt>{t.agentAsked}</dt>
          <dd>
            <q>
              <bdi>{asked}</bdi>
            </q>
          </dd>
        </div>
      )}
      <div>
        <dt>{t.agentWhyHere}</dt>
        <dd>
          {t[reasonWords(reason)]}{' '}
          <time className="small muted" dateTime={at}>
            {date(at)}
          </time>
        </dd>
      </div>
      <NotedFacts chat={chat} notes={summary} />
    </dl>
  );
}
