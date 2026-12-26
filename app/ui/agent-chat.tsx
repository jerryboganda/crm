'use client';

import type { HandoverReason } from '../../src/ai/handover-reasons';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import { NotedFacts } from './agent-notes';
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
  return <span className="small muted">{agent.answers ? t.agentAnswers : t.agentPaused}</span>;
}

/** What the agent knows, right above the reply, until a person has written to the customer. */
export function HandedOver({ record: { agent, conversation } }: { record: ConversationRecord }) {
  const t = useText();
  if (!agent?.handover?.fresh) return null;
  return (
    <details className="notice handover" open>
      <summary>{t.agentHandedOver}</summary>
      <Summary chat={conversation.id} handover={agent.handover} />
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
        <details>
          <summary>{t.agentLastHandover}</summary>
          <Summary chat={conversation.id} handover={handover} />
        </details>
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
    <div className="stack tight">
      <p>
        {t[reasonWords(reason)]}{' '}
        <time className="small muted" dateTime={at}>
          {date(at)}
        </time>
      </p>
      <dl className="handover-facts">
        <div>
          <dt>{t.agentNext}</dt>
          <dd>
            <bdi>{toSettle || t[next ?? 'nextAnswer']}</bdi>
          </dd>
        </div>
        {asked && (
          <div>
            <dt>{t.agentAsked}</dt>
            <dd>
              <bdi>{asked}</bdi>
            </dd>
          </div>
        )}
        <NotedFacts chat={chat} notes={summary} />
      </dl>
    </div>
  );
}
