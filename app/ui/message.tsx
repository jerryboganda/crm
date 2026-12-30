'use client';

import Link from 'next/link';
import type { ConversationRecord, Delivery } from '../../src/records';
import type { en } from '../language';
import { CallFacts } from './calls';
import { categoryLabels } from './categories';
import { SentFile } from './files';
import { MailCameBack, MailFacts, MailMessage, MailText } from './mail';
import { useHolder } from './ownership';
import { fill, usePreferences, useText } from './preferences';
import { reasonFor } from './reasons';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { useClock, useMinutesLeft } from './time-left';

export type Message = ConversationRecord['messages'][number];

export const stateLabels: Record<Delivery, keyof typeof en> = {
  queued: 'queuedState',
  sending: 'queuedState',
  sent: 'sentState',
  delivered: 'deliveredState',
  read: 'readState',
  failed: 'failedState',
  unsure: 'unsureState',
};
const reached: Partial<Record<Delivery, number>> = { sent: 1, delivered: 2, read: 3 };

/** Who or what sent it, in words. */
function useOrigin() {
  const t = useText();
  return ({ sender, author, scheduled, sent_from }: Message) => {
    if (!sender) return author;
    const name = author ?? '';
    return {
      person: scheduled ? fill(t.scheduledBy, { name }) : name,
      automation: t.automaticReply,
      ai: t.aiReply,
      phone: t.fromPhone,
      external: author ? fill(t.fromColleagueElsewhere, { name }) : sent_from && t.fromElsewhere,
    }[sender];
  };
}

export function MessageContent({ message, record }: { message: Message; record: ConversationRecord }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { time } = useClock(active.time_zone);
  const { direction, state, mail } = message;
  const origin = useOrigin()(message);
  const names = new Intl.ListFormat(locale, { type: 'conjunction' }).format(message.mentions);
  const files = message.files.map((file) => <SentFile file={file} helped={record.ai.voice} key={file.id} />);
  if (message.call)
    return (
      <>
        <CallFacts call={message.call} />
        <span className="meta">
          <time dateTime={message.created_at} title={date(message.created_at)}>
            {time(message.created_at)}
          </time>
        </span>
      </>
    );
  return (
    <>
      {direction === 'note' && (
        <strong className="meta">
          {t.note}
          {message.mentions.length > 0 && ` · ${fill(t.mentioned, { names })}`}
        </strong>
      )}
      {message.context && <About context={message.context} />}
      {mail ? (
        <MailMessage mail={mail}>
          {message.text && <MailText text={message.text} />}
          {files}
        </MailMessage>
      ) : (
        <>
          {message.text && <p dir="auto">{message.text}</p>}
          {files}
        </>
      )}
      <span className="meta">
        <time dateTime={message.created_at} title={date(message.created_at)}>
          {time(message.created_at)}
        </time>
        {origin && (
          <>
            {' · '}
            <bdi>{origin}</bdi>
          </>
        )}
        {mail && <MailFacts mail={mail} />}
        {message.drafted && ` · ${message.drafted === 'edited' ? t.aiDraftEdited : t.aiDraft}`}
        {message.imported && ` · ${t.pastMessage}`}
        {message.score !== null && (
          <>
            {' · '}
            <strong>{fill(t.rated, { score: String(message.score) })}</strong>
          </>
        )}
        {direction === 'outgoing' && !state && !record.conversation.kind && ` · ${t.sentDemo}`}
        {state && state !== 'failed' && state !== 'unsure' && (
          <span className="delivery" data-reached={reached[state] ?? 0}>
            <span className="delivery-line" aria-hidden="true" />
            {t[stateLabels[state]]}
          </span>
        )}
      </span>
      {message.waited && <Waited {...message.waited} />}
      {(state === 'failed' || state === 'unsure') && <Undelivered message={message} record={record} />}
      {message.corrections.length > 0 && <Corrected message={message} />}
    </>
  );
}

/** How long the customer had waited when this reply left. */
function Waited({ first, asked, elapsed, working, late }: NonNullable<Message['waited']>) {
  const t = useText();
  const { active } = useWorkspace();
  const { wait } = useFormats(active.time_zone);
  const open = wait(working);
  return (
    <span className="meta waited">
      {fill(first ? t.firstReplyAfter : t.replyAfter, { time: wait(elapsed) })}
      {asked
        ? ` · ${fill(t.waitedAsked, { time: open })}`
        : open !== wait(elapsed) && ` · ${working < 1 ? t.waitedClosed : fill(t.waitedOpen, { time: open })}`}
      {late && (
        <>
          {' · '}
          <strong className="unowned">{t.replyWasLate}</strong>
        </>
      )}
    </span>
  );
}

const contexts = {
  story_reply: 'storyReply',
  story_mention: 'storyMention',
  ad: 'fromAdvert',
  post: 'fromPost',
  link: 'fromLink',
} as const;

/** The story, advert or link that the customer was looking at. */
function About({ context: { kind, title, url } }: { context: NonNullable<Message['context']> }) {
  const t = useText();
  const story = kind.startsWith('story');
  return (
    <p className="small message-about">
      <strong>{t[contexts[kind]]}</strong>
      {title && (
        <>
          {': '}
          <bdi>{title}</bdi>
        </>
      )}
      {url && (
        <>
          {' · '}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label={`${t.contextOpen}: ${t[contexts[kind]]}`}
            title={story ? t.storyMayEnd : undefined}
          >
            {t.contextOpen}
          </a>
        </>
      )}
    </p>
  );
}

/** What a supervisor confirmed was wrong in this reply. The customer has heard nothing about it. */
function Corrected({ message }: { message: Message }) {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <div className="corrected stack tight small">
      <strong>{t.correctedTitle}</strong>
      <ul className="stack tight">
        {message.corrections.map(({ excerpt, correction, category }, index) => (
          <li key={index} dir="auto">
            {fill(t.correctedWas, { excerpt })}
            <br />
            {correction ? (
              <strong>{fill(t.correctedNow, { correction })}</strong>
            ) : (
              <strong>{t[categoryLabels[category]]}</strong>
            )}
          </li>
        ))}
      </ul>
      <p>{t.correctedHelp}</p>
      <p>
        <Link href={`/review?message=${message.id}`}>
          {active.role === 'agent' ? t.correctedAnswer : t.reviewTitle}
        </Link>
      </p>
    </div>
  );
}

/** Says why a reply did not get through and offers only the steps that can still help. */
function Undelivered({ message, record }: { message: Message; record: ConversationRecord }) {
  const t = useText();
  const { busy, run, write, ask } = useWorkspace();
  const readOnly = useReadOnly();
  const holder = useHolder(record);
  const unsure = message.state === 'unsure';
  const { live, window_until: until } = record.conversation;
  const open = !useMinutesLeft(until)?.ended && live;
  const returned = message.mail?.returned ? message.mail : null;
  const { label, code } = reasonFor(message.failure);
  const step = (name: 'check' | 'arrived' | 'resend') =>
    void run(() => write({ action: 'delivery', message: message.id, step: name }));
  return (
    <div className="undelivered stack tight">
      <p>
        <strong>{returned ? t.mailCameBack : t[stateLabels[message.state!]]}</strong>
        <br />
        {unsure ? t.unsureHelp : fill(t[label], { code: code ?? '' })}
        {!unsure && code && label !== 'refusedCode' && (
          <>
            {' '}
            <span className="small muted">{fill(t.codeTag, { code })}</span>
          </>
        )}
        {returned && (
          <>
            {' '}
            <MailCameBack mail={returned} />
          </>
        )}
      </p>
      {!readOnly && !message.imported && (
        <div className="row">
          {unsure && (
            <>
              <button className="quiet" disabled={busy} onClick={() => step('check')}>
                {t.lookAgain}
              </button>
              <button className="quiet" disabled={busy} onClick={() => step('arrived')}>
                {t.itArrived}
              </button>
            </>
          )}
          {open &&
            holder === null &&
            !returned &&
            !message.answers &&
            !['heldBack', 'writeAgain', 'agentOff'].includes(message.failure ?? '') && (
              <button
                className="quiet"
                disabled={busy}
                onClick={() =>
                  unsure
                    ? void ask({ title: t.sendAgain, detail: t.sendAgainConfirm, confirm: t.sendAgain }).then(
                        (agreed) => {
                          if (agreed) step('resend');
                        },
                      )
                    : step('resend')
                }
              >
                {t.sendAgain}
              </button>
            )}
        </div>
      )}
    </div>
  );
}
