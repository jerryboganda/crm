'use client';

import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import type { HandoverSummary } from '../../src/ai/handover';
import type { Intent, NotesView } from '../../src/ai/notes';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import { instantOf, localOf, zoneName } from './clock';
import { useFieldWords } from './custom-fields';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

export const intents: Record<Intent, keyof typeof en> = {
  purchase: 'wantsPurchase',
  question: 'wantsQuestion',
  access: 'wantsAccess',
  activation: 'wantsActivation',
  payment: 'wantsPayment',
  refund: 'wantsRefund',
  complaint: 'wantsComplaint',
};

/** Where a fact comes from: the message that says it, or the team. */
function Origin({
  chat,
  message,
  edited,
  onShow,
}: {
  /** Null where the reader may not open it. */
  chat: string | null;
  message?: string;
  edited?: boolean;
  onShow?: () => void;
}) {
  const t = useText();
  if (edited) return <span className="small muted">{t.notesByPerson}</span>;
  return message && chat ? (
    <Link
      className="small note-origin"
      href={`${conversationLink(chat)}?message=${message}`}
      onClick={onShow}
    >
      <Icon name="reply" size={18} />
      {t.notesMessage}
    </Link>
  ) : null;
}
const Fact = ({ name, children }: { name: ReactNode; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

/** What the agent noted, for its card and for whoever takes the chat over. Only the card also names what is unknown. */
export function NotedFacts({
  chat,
  notes: { intent, details = [], product, followup, links = [], values = [] },
  whole = false,
  onShow,
}: {
  chat: string;
  notes: Pick<HandoverSummary, 'intent' | 'details' | 'product' | 'links'> & {
    followup?: HandoverSummary['followup'] | NotesView['followup'];
    values?: NotesView['values'];
  };
  whole?: boolean;
  /** Lets a sheet that lies over the chat go away. */
  onShow?: () => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { name, show } = useFieldWords();
  const unknown = <span className="muted">{t.notesUnknown}</span>;
  return (
    <>
      {(intent || whole) && (
        <Fact name={t.notesIntent}>
          {intent ? (
            <>
              {t[intents[intent.purpose]]} <Origin chat={chat} onShow={onShow} {...intent} />
            </>
          ) : (
            unknown
          )}
        </Fact>
      )}
      {details.map((detail) => (
        <Fact key={detail.name} name={<bdi>{detail.name}</bdi>}>
          <bdi>{detail.said}</bdi> <Origin chat={chat} onShow={onShow} {...detail} />
        </Fact>
      ))}
      {values.map((field) => (
        <Fact key={field.id} name={<bdi>{name(field)}</bdi>}>
          <bdi>{show(field, field.value!)}</bdi>{' '}
          <Origin chat={field.chat} message={field.message} onShow={onShow} />
        </Fact>
      ))}
      {whole && !details.length && !values.length && <Fact name={t.notesDetails}>{unknown}</Fact>}
      {(product || whole) && (
        <Fact name={t.agentRecommended}>
          {product ? (
            <>
              <bdi>{product.name}</bdi>
              {product.why && (
                <>
                  <br />
                  <bdi>{product.why}</bdi>
                </>
              )}{' '}
              <Origin chat={chat} onShow={onShow} {...product} />
            </>
          ) : (
            unknown
          )}
        </Fact>
      )}
      {(links.length > 0 || whole) && (
        <Fact name={t.notesLinks}>
          {links.length ? (
            <ul className="note-links">
              {links.map(({ title, message, at }) => (
                <li key={`${title}:${message}`}>
                  <bdi>{title}</bdi>{' '}
                  <time className="small muted" dateTime={at}>
                    {date(at)}
                  </time>{' '}
                  <Origin chat={chat} onShow={onShow} message={message} />
                </li>
              ))}
            </ul>
          ) : (
            unknown
          )}
        </Fact>
      )}
      {(followup || whole) && (
        <Fact name={t.notesFollowup}>
          {followup ? (
            <>
              {followup.at ? <time dateTime={followup.at}>{date(followup.at)}</time> : t.notesNoTime}
              <br />
              <bdi>{followup.said}</bdi> <Origin chat={chat} onShow={onShow} {...followup} />
              {'planned' in followup && followup.planned && (
                <span className="hint note-line">
                  {followup.outreach ? t.notesFollowupMessage : t.notesFollowupTask}
                </span>
              )}
            </>
          ) : (
            unknown
          )}
        </Fact>
      )}
    </>
  );
}

/** The notes of the agent, which staff can put right. */
export function AgentNotes({
  record,
  readOnly,
  onShow,
}: {
  record: ConversationRecord;
  readOnly: boolean;
  onShow?: () => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  // The form keeps what it was opened with, so news from the customer never takes away what somebody types.
  const [opened, setOpened] = useState<NotesView | null>(null);
  const { notes, conversation } = record;
  if (!notes) return null;
  const empty =
    ![notes.intent, notes.product, notes.followup].some(Boolean) &&
    ![notes.details, notes.values, notes.links].some(({ length }) => length > 0);
  return (
    <section>
      <h3>{t.notesTitle}</h3>
      {opened ? (
        <NotesForm
          key={opened.version}
          chat={conversation.id}
          notes={opened}
          outdated={opened.version !== notes.version}
          onRenew={() => setOpened(notes)}
          onClose={() => setOpened(null)}
        />
      ) : (
        <>
          <p className="hint">{empty ? t.notesEmpty : t.notesHelp}</p>
          {!empty && (
            <dl className="handover-facts">
              <NotedFacts chat={conversation.id} notes={notes} whole onShow={onShow} />
            </dl>
          )}
          {notes.by && notes.at && (
            <p className="small muted">{fill(t.notesLast, { by: notes.by, time: date(notes.at) })}</p>
          )}
          {!readOnly && (
            <button type="button" className="quiet" onClick={() => setOpened(notes)}>
              <Icon name="edit" size={20} />
              {t.notesEdit}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function NotesForm({
  chat,
  notes,
  outdated,
  onRenew,
  onClose,
}: {
  chat: string;
  notes: NotesView;
  outdated: boolean;
  onRenew: () => void;
  onClose: () => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, run, write, notify } = useWorkspace();
  const zone = active.time_zone;
  const [rows, setRows] = useState(() => notes.details.map((one) => ({ ...one, key: crypto.randomUUID() })));
  const { intent, product, followup } = notes;
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? '').trim();
        const at = text('at');
        const same = followup?.at && at === localOf(followup.at, zone);
        void run(async () => {
          await write({
            ...{ action: 'agent-notes', conversation: chat, version: notes.version },
            intent: text('intent') || null,
            details: rows.map(({ key }) => ({ name: text(`name:${key}`), said: text(`said:${key}`) })),
            product: text('product') ? { name: text('product'), why: text('why') } : null,
            followup: text('agreed')
              ? {
                  said: text('agreed'),
                  at: same ? new Date(followup.at!).toISOString() : at ? instantOf(at, zone) : null,
                }
              : null,
          });
          notify('notesKept');
          onClose();
        });
      }}
    >
      {outdated && (
        <div className="stack tight" role="status">
          <p className="cost-word">
            <Icon name="alert" size={20} />
            <span>{t.notesChanged}</span>
          </p>
          <button type="button" className="quiet" onClick={onRenew}>
            <Icon name="refresh" size={20} />
            {t.notesRenew}
          </button>
        </div>
      )}
      <label>
        {t.notesIntent}
        <select name="intent" defaultValue={intent?.purpose ?? ''} autoFocus>
          <option value="">{t.notesUnknown}</option>
          {Object.entries(intents).map(([value, label]) => (
            <option key={value} value={value}>
              {t[label]}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="stack note-details">
        <legend>{t.notesDetails}</legend>
        {rows.map(({ key, name, said }) => (
          <div key={key} className="note-pair">
            <label>
              {t.notesDetailName}
              <input
                name={`name:${key}`}
                defaultValue={name}
                required
                maxLength={40}
                dir="auto"
                autoComplete="off"
              />
            </label>
            <label>
              {t.notesDetailSaid}
              <input
                name={`said:${key}`}
                defaultValue={said}
                required
                maxLength={300}
                dir="auto"
                autoComplete="off"
              />
            </label>
            <button
              type="button"
              className="quiet"
              onClick={() => setRows(rows.filter((row) => row.key !== key))}
            >
              <Icon name="trash" size={20} />
              {fill(t.notesDropDetail, { name: name || t.notesNewDetail })}
            </button>
          </div>
        ))}
        {rows.length < 24 && (
          <button
            type="button"
            className="quiet"
            onClick={() => setRows([...rows, { name: '', said: '', key: crypto.randomUUID() }])}
          >
            <Icon name="plus" size={20} />
            {t.notesAddDetail}
          </button>
        )}
      </fieldset>
      <label>
        {t.agentRecommended}
        <input name="product" defaultValue={product?.name} maxLength={200} dir="auto" autoComplete="off" />
      </label>
      <label>
        {t.notesWhy}
        <textarea name="why" defaultValue={product?.why} maxLength={500} rows={2} dir="auto" />
      </label>
      <label>
        {t.notesFollowupSaid}
        <input name="agreed" defaultValue={followup?.said} maxLength={300} dir="auto" autoComplete="off" />
      </label>
      <label>
        {fill(t.notesFollowupAt, { zone: zoneName(zone, locale) })}
        <input
          name="at"
          type="datetime-local"
          defaultValue={followup?.at ? localOf(followup.at, zone) : ''}
        />
      </label>
      <div className="row">
        <Save>{t.notesKeep}</Save>
        <button type="button" className="quiet" onClick={onClose}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
