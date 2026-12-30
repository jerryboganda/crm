'use client';

import { initials } from '../frame';
import { Icon } from '../icons';
import { fill, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { ThreadLine, ThreadStroke } from '../thread-line';
import type { Shown, Words } from './content';
import { usePick } from './load';
import { Press, Spot, Typed, useStage } from './stage';

/** Made-up people. Every lesson has the same ones, so somebody learns the work and not new names. */
export const people = {
  sara: {
    name: { en: 'Sara Khaled', ar: 'سارة خالد' },
    says: {
      en: 'Hello, do you still have the blue backpack? Can I pay online?',
      ar: 'مرحبًا، هل الحقيبة الزرقاء ما زالت متوفرة؟ وهل يمكنني الدفع إلكترونيًا؟',
    },
    minutes: 12,
  },
  omar: {
    name: { en: 'Omar Nabil', ar: 'عمر نبيل' },
    says: {
      en: 'I sent the payment this morning.',
      ar: 'أرسلت المبلغ صباح اليوم.',
    },
    minutes: 7,
  },
  lina: {
    name: { en: 'Lina Haddad', ar: 'لينا حداد' },
    says: { en: 'What time do you open tomorrow?', ar: 'متى تفتحون غدًا؟' },
    minutes: 3,
  },
} satisfies Record<string, { name: Words; says: Words; minutes: number }>;
type PersonName = keyof typeof people;
const everyone: PersonName[] = ['sara', 'omar', 'lina'];
const price = 24500;
const item: Words = { en: 'Blue backpack', ar: 'حقيبة ظهر زرقاء' };

const channel = 'WhatsApp';

const Face = ({ name }: { name: string }) => (
  <span className="person">
    <span className="avatar" aria-hidden="true">
      {initials(name)}
    </span>
    <strong>
      <bdi>{name}</bdi>
    </strong>
  </span>
);

function Wait({ minutes }: { minutes: number }) {
  const t = useText();
  const { active } = useWorkspace();
  const { left } = useFormats(active.time_zone);
  return <>{fill(t.waitingFor, { time: left(minutes) })}</>;
}

/** Today: the customer who waited longest, and those who wait too. `opened` leads on to the chat. */
function TodayScreen({ shown }: { shown: Shown }) {
  const t = useText();
  const pick = usePick();
  const first = shown.first as PersonName | undefined;
  if (shown.opened) return <ChatScreen shown={{ ...shown, taken: true }} />;
  if (!first)
    return (
      <div className="stage-today">
        <Spot name="next" className="next-up arrives">
          <span className="threadline">
            <ThreadStroke reached={1} />
          </span>
          <p className="person">
            <strong>{t.caughtUp}</strong>
          </p>
          <p>{t.caughtUpHelp}</p>
          <span className="button">{t.goToTasks}</span>
        </Spot>
      </div>
    );
  const { name, says, minutes } = people[first];
  return (
    <div className="stage-today">
      <Spot name="next" className="next-up arrives" key={first}>
        <div className="next-head">
          <h3>{t.nextUp}</h3>
          <span className="next-wait">
            <Icon name="clock" size={18} />
            <Wait minutes={minutes} />
          </span>
        </div>
        <Face name={pick(name)} />
        <p className="said">{pick(says)}</p>
        <Spot name="why" className="next-why small">
          <bdi>{channel}</bdi>
          <bdi>{t.whyNew}</bdi>
        </Spot>
        <Press name="reply" className="button">
          <Icon name="reply" size={20} />
          {fill(t.replyTo, { name: pick(name) })}
        </Press>
      </Spot>
      <Spot name="others" className="panel stack tight">
        <h3>{t.alsoWaiting}</h3>
        {everyone
          .filter((one) => one !== first)
          .map((one) => (
            <Press key={one} name={`other-${one}`} className="stage-row">
              <strong>
                <bdi>{pick(people[one].name)}</bdi>
              </strong>
              <span className="muted">
                <Wait minutes={people[one].minutes} />
              </span>
            </Press>
          ))}
      </Spot>
    </div>
  );
}

/** The inbox with one chat, and the customer's offers beside it. On a narrow stage `pane` is the one in sight. */
function ChatScreen({ shown }: { shown: Shown }) {
  const { pane = 'chat', list, side } = shown;
  return (
    <div className={`stage-inbox shows-${pane} ${list ? 'has-list' : ''} ${side ? 'has-side' : ''}`}>
      {!!list && <Rows shown={shown} />}
      {shown.open === false ? <Unopened /> : <Chat shown={shown} />}
      {!!side && <Offers shown={shown} />}
    </div>
  );
}

function Unopened() {
  const t = useText();
  return (
    <div className="stage-empty stage-chat">
      <h3>{t.choose}</h3>
    </div>
  );
}

function Rows({ shown }: { shown: Shown }) {
  const t = useText();
  const pick = usePick();
  return (
    <div className="stage-list">
      {everyone.map((one) => {
        const mine = one === 'omar' || (one === 'sara' && !!shown.taken);
        return (
          <Press
            key={one}
            name={`row-${one}`}
            className={`thread-row ${one === 'sara' && shown.open !== false ? 'is-open' : ''}`}
          >
            <Face name={pick(people[one].name)} />
            <span className="detail">
              <span>{pick(people[one].says)}</span>
            </span>
            <span className="when">
              <bdi>{channel}</bdi>
              {one === 'sara'
                ? !shown.taken && (
                    <strong className="unowned" data-spot="mark">
                      {t.sharedQueue}
                    </strong>
                  )
                : !mine && <strong className="unowned">{t.sharedQueue}</strong>}
            </span>
          </Press>
        );
      })}
    </div>
  );
}

function Chat({ shown }: { shown: Shown }) {
  const t = useText();
  const pick = usePick();
  const { live, draft, write } = useStage();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const { left, money } = useFormats(active.time_zone);
  const { taken, note, writing, sent, reached, noted, called, attached, side } = shown;
  const words = (value: unknown) => (typeof value === 'string' ? value : pick(value as Words));
  const colleague = pick({ en: 'Mona', ar: 'منى' });
  const link = `${fill(t.offerLine, { name: pick(item), price: money(price, active.currency) })}\npay.example/8f3a`;
  const typed = writing ? pick(writing as Words) : attached ? link : '';
  return (
    <div className="stage-chat">
      <div className="stage-chat-head">
        <Face name={pick(people.sara.name)} />
        <Spot name="holder" className="small">
          {taken ? (
            <span key="mine" className="muted arrives">
              {t.handledByYou}
            </span>
          ) : (
            <span className="unowned">{t.sharedQueue}</span>
          )}
        </Spot>
        <Spot name="time-left" className="small muted">
          {fill(t.windowLeft, { time: left(23 * 60) })}
        </Spot>
        {!taken && (
          <Press name="take" className="primary">
            <Icon name="user" size={20} />
            {t.take}
          </Press>
        )}
        {!!side && (
          <Press name="side" className="quiet stage-narrow">
            {t.customerAndOffers}
          </Press>
        )}
      </div>
      <div className="stage-lines">
        <Spot name="message" className="message">
          <p>{pick(people.sara.says)}</p>
          <span className="meta">
            {new Intl.DateTimeFormat(locale, {
              timeStyle: 'short',
              timeZone: 'UTC',
            }).format(new Date(Date.UTC(2026, 0, 5, 10, 12)))}
          </span>
        </Spot>
        {!!noted && (
          <Spot name="noted" className="message note arrives">
            <strong className="meta">
              {t.note}
              {!!called && ` · ${fill(t.mentioned, { names: colleague })}`}
            </strong>
            <p dir="auto">{words(noted)}</p>
          </Spot>
        )}
        {!!sent && (
          <Spot name="sent" className="message outgoing flies">
            <p dir="auto">{sent === 'link' ? link : words(sent)}</p>
            <span className="meta">
              <bdi>{snapshot.colleagues.find(({ user_id }) => user_id === snapshot.viewer)?.name}</bdi>
              <span className="delivery" data-reached={(reached as number) ?? 2}>
                <span className="delivery-line" aria-hidden="true" />
                {t.deliveredState}
              </span>
            </span>
          </Spot>
        )}
      </div>
      <Spot name="composer" className={`stage-composer ${note ? 'is-note' : ''}`}>
        {live && !attached ? (
          <textarea
            data-spot="box"
            dir="auto"
            aria-label={note ? t.note : t.compose}
            placeholder={note ? t.keyNote : t.compose}
            rows={2}
            maxLength={280}
            value={draft}
            onChange={(event) => write(event.target.value)}
          />
        ) : (
          <div data-spot="box" className="stage-box" dir="auto">
            {typed ? (
              <Typed key={typed} text={typed} />
            ) : (
              <span className="muted">{note ? t.keyNote : t.compose}</span>
            )}
          </div>
        )}
        {!!note && (
          <p className="small stage-note-line">
            {t.noteForTeam} {!!called && <strong>{fill(t.mentioned, { names: colleague })}</strong>}
          </p>
        )}
        <div className="stage-foot">
          <Press name="note" className="text stage-switch" aria-pressed={!!note}>
            <span className={`stage-knob ${note ? 'is-on' : ''}`} aria-hidden="true" />
            {t.note}
          </Press>
          {!!note && (
            <Press name="call" className="quiet">
              {t.mention}
            </Press>
          )}
          {note ? (
            <Press name="save-note" className="save-note">
              {t.saveNote}
            </Press>
          ) : (
            <Press name="send" className="primary">
              <Icon name="send" size={20} />
              {fill(t.sendOn, { channel })}
            </Press>
          )}
        </div>
      </Spot>
    </div>
  );
}

function Offers({ shown }: { shown: Shown }) {
  const t = useText();
  const pick = usePick();
  const { active } = useWorkspace();
  const { money, count } = useFormats(active.time_zone);
  const { form, quoted, stage = 'Interested' } = shown;
  return (
    <div className="stage-side">
      <h3>{t.offers}</h3>
      <article className="deal">
        <h4>{pick(item)}</h4>
        <Spot name="thread">
          <ThreadLine stage={stage as string} completion={active.completion_stage} />
        </Spot>
        {quoted ? (
          <Spot name="ready" className="offer arrives">
            <p>
              <Icon name="tag" size={20} /> <strong>{pick(item)}</strong>{' '}
              <bdi>{money(price, active.currency)}</bdi>
            </p>
            <Press name="use-link" className="primary">
              {t.copyDraft}
            </Press>
            <Press name="use-offer" className="quiet">
              {t.attachOffer}
            </Press>
          </Spot>
        ) : form ? (
          <Spot name="form" className="stage-form arrives">
            <span className="small">{t.product}</span>
            <span className="stage-field">
              {pick(item)} · {money(price, active.currency)}
            </span>
            <span className="small">{t.quantity}</span>
            <span className="stage-field">{count(1)}</span>
            <Press name="check-offer" className="primary">
              {t.quote}
            </Press>
          </Spot>
        ) : (
          stage === 'Interested' && (
            <Press name="prepare" className="primary">
              <Icon name="tag" size={20} />
              {t.prepareOffer}
            </Press>
          )
        )}
      </article>
    </div>
  );
}

export const screens = { today: TodayScreen, chat: ChatScreen };
