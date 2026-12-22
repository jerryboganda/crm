'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import Attachments from './attachments';
import { fill, usePreferences, useText } from './preferences';
import SavedReplies from './saved-replies';
import { useFormats, useWorkspace } from './session';

export type Quote = {
  id: string;
  ref: string;
  url: string;
  offer: { name: string; amount: number; currency: string };
};
type Attached = { id: string; name: string };
type Stored = { text: string; base: string | null; offers: Attached[] };

const longest = 4000;

/** Drafts live on this device, one for each person, workspace and conversation. */
export function useDraft(conversation: string, shown: string) {
  const t = useText();
  // The next draft can start before the message just sent has loaded back.
  const [sent, setSent] = useState<{ after: string; id: string }>();
  const latest = sent?.after === shown ? sent.id : shown;
  const { active, snapshot } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const key = `crm:draft:${snapshot.viewer}:${active.id}:${conversation}`;
  const [stored, setStored] = useState<Stored>(() => ({
    text: localStorage.getItem(key) ?? '',
    base: localStorage.getItem(`${key}:base`),
    offers: JSON.parse(localStorage.getItem(`${key}:offers`) ?? '[]'),
  }));
  const [note, setNote] = useState(false);

  function save(next: Stored) {
    const values = {
      [key]: next.text,
      [`${key}:base`]: next.base,
      [`${key}:offers`]: next.offers.length ? JSON.stringify(next.offers) : '',
    };
    for (const [name, value] of Object.entries(values))
      if (value) localStorage.setItem(name, value);
      else localStorage.removeItem(name);
    setStored(next);
  }
  function edit(text: string, offers = stored.offers) {
    save(
      text
        ? {
            text,
            base: stored.text ? stored.base : latest,
            offers: offers.filter(({ name }) => text.includes(name)),
          }
        : { text: '', base: null, offers: [] },
    );
  }

  return {
    ...stored,
    note,
    setNote,
    edit,
    /** Someone wrote after this draft was started. */
    stale: !!stored.text && (stored.base ?? '') !== latest,
    review: () => save({ ...stored, base: latest }),
    finish(id: string) {
      setSent({ after: shown, id });
      edit('');
    },
    drop: (id: string) => save({ ...stored, offers: stored.offers.filter((offer) => offer.id !== id) }),
    useOffer({ id, offer }: Quote, link?: string) {
      const line = fill(t.offerLine, { name: offer.name, price: money(offer.amount, offer.currency) });
      const missing = [line, link].filter((part) => part && !stored.text.includes(part));
      edit([stored.text.trim(), ...missing].filter(Boolean).join('\n'), [
        ...stored.offers.filter((attached) => attached.id !== id),
        { id, name: offer.name },
      ]);
      setNote(false);
    },
  };
}
export type Draft = ReturnType<typeof useDraft>;

export function Composer({ record, draft }: { record: ConversationRecord; draft: Draft }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, notice, submit, write, notify } = useWorkspace();
  const { id } = record.conversation;
  return (
    <div className="composer">
      <div className="composer-tools">
        <SavedReplies
          onInsert={(reply) => {
            const next = draft.text ? `${draft.text}\n\n${reply}` : reply;
            if (next.length > longest) return false;
            draft.edit(next);
          }}
        />
        <Attachments workspace={active.id} conversation={id} locale={locale} />
      </div>
      <form
        className="stack tight"
        onSubmit={(event) =>
          submit(event, async () => {
            if (draft.stale) throw new Error('changed');
            const sent = await write({
              action: 'reply',
              conversation: id,
              text: draft.text,
              lastMessage: draft.base || null,
              request: crypto.randomUUID(),
              private: draft.note,
              offers: draft.note ? [] : draft.offers.map((offer) => offer.id),
            });
            draft.finish(sent.id);
          })
        }
      >
        <label>
          {draft.note ? t.note : t.compose}
          <textarea
            value={draft.text}
            dir="auto"
            onChange={(event) => draft.edit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            maxLength={longest}
            required
            rows={3}
          />
        </label>
        <AnimatePresence initial={false}>
          {!draft.note &&
            draft.offers.map((offer) => (
              <m.div
                className="attached"
                key={offer.id}
                initial={{ opacity: 0, x: locale === 'ar' ? -96 : 96 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
              >
                <span className="small">
                  {t.attachedOffer} · <strong>{offer.name}</strong>
                </span>
                <button
                  className="text"
                  type="button"
                  aria-label={fill(t.removeOffer, { name: offer.name })}
                  onClick={() => draft.drop(offer.id)}
                >
                  {t.remove}
                </button>
              </m.div>
            ))}
        </AnimatePresence>
        {draft.stale && (
          <div className="row">
            <p className="notice warning" role="status">
              {t.changed}
            </p>
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() => {
                draft.review();
                if (notice === 'changed') notify(undefined);
              }}
            >
              {t.reviewLatest}
            </button>
          </div>
        )}
        <div className="composer-foot">
          <label className="toggle">
            <input
              type="checkbox"
              checked={draft.note}
              onChange={(event) => draft.setNote(event.target.checked)}
            />
            {t.note}
          </label>
          <button disabled={busy || !draft.text.trim() || draft.stale} className="primary">
            {draft.note ? t.saveNote : t.send}
          </button>
        </div>
      </form>
    </div>
  );
}
