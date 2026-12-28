'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef, useState } from 'react';
import type { Draft, DraftSource } from '../../src/ai/drafts';
import type { en } from '../language';
import { reasonWords } from './agent-chat';
import { usePictureAddress } from './approval';
import { useFault } from './fault';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Language = Draft['language'];

export const helps: Record<string, Label> = {
  price: 'helpPrice',
  policy: 'helpPolicy',
  decision: 'helpDecision',
  draftRefused: 'helpRefused',
  chooseAccount: 'helpAccount',
  pricesUnavailable: 'helpNoPrices',
  conflict: 'helpConflict',
  expired: 'helpExpired',
  noPicture: 'helpNoPicture',
  noLink: 'helpNoLink',
};
const kinds = {
  answer: 'sourceAnswer',
  quote: 'sourceQuote',
  link: 'sourceLink',
  image: 'sourceImage',
} as const;
const path = '/api/ai/drafts';

/**
 * Asks for a draft beside the reply box. It never holds up typing or sending while it waits. `about` says what for, and
 * `ready` is one that the agent wrote when the customer wrote, which shows until something else takes its place.
 */
export function useSuggestion(about: object, ready: Draft | null = null) {
  const { post } = useWorkspace();
  const [state, setState] = useState<{ working?: boolean; draft?: Draft; fault?: string }>({});
  const turn = useRef(0);
  const last = useRef<Draft>(undefined);
  last.current = state.draft;
  // Only a draft nobody used is thrown away. If that fails, the draft simply stays on record as unused.
  const discard = (draft?: Draft) => {
    if (draft) void post(path, { action: 'discard', draft: draft.id }).catch(() => {});
  };
  const given = useRef<string>(undefined);
  useEffect(() => {
    if (ready?.id === given.current) return;
    const before = given.current;
    given.current = ready?.id;
    setState((now) =>
      now.working || (now.draft && now.draft.id !== before) ? now : ready ? { draft: ready } : {},
    );
  }, [ready]);
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  return {
    ...state,
    open: !!(state.working || state.draft || state.fault),
    async ask(language?: Language) {
      const mine = ++turn.current;
      discard(last.current);
      setState({ working: true });
      try {
        const draft: Draft = await post(path, {
          ...about,
          ...(language && { language }),
        });
        if (mine === turn.current) setState({ draft });
        else discard(draft);
      } catch (error) {
        if (mine === turn.current)
          setState({ fault: error instanceof Error ? error.message : 'aiUnavailable' });
      }
    },
    /** `used` keeps the draft on record as the start of the reply. */
    close(used = false) {
      turn.current++;
      if (!used) discard(last.current);
      setState({});
    },
  };
}
export type Suggesting = ReturnType<typeof useSuggestion>;

export function Suggestion({
  suggesting,
  onUse,
  onPass,
}: {
  suggesting: Suggesting;
  /** False when the reply would grow past its limit. */
  onUse: (draft: Draft) => boolean;
  /** Gives the chat to the team that the business named for this topic. */
  /** Left out where there is no chat to pass on. */
  onPass?: (draft: Draft) => void;
}) {
  const t = useText();
  const fault = useFault();
  const { busy } = useWorkspace();
  const [long, setLong] = useState(false);
  const { working, draft, open } = suggesting;
  const { locale } = usePreferences();
  const topic = draft?.topic;
  const helper = locale === 'ar' ? topic?.helperAr : topic?.helperEn;
  const other: Language = draft?.language === 'ar' ? 'en' : 'ar';
  return (
    <AnimatePresence>
      {open && (
        <m.section
          className="suggestion stack tight"
          aria-label={t.suggestTitle}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
        >
          <div className="suggestion-body stack tight">
            <h3 className="with-icon">
              <Icon name="draft" size={20} />
              {t.suggestTitle}
            </h3>
            <div role="status" className="stack tight">
              {working && <ThreadLoader label={t.suggestWorking} />}
              {suggesting.fault && <p>{fault(suggesting.fault)}</p>}
              {draft?.help && (
                <p className="notice warning">
                  {t[helps[draft.help] ?? reasonWords(draft.help)]}
                  {draft.question && (
                    <>
                      <br />
                      <span dir="auto">{fill(t.suggestSettle, { question: draft.question })}</span>
                    </>
                  )}
                </p>
              )}
              {draft?.text && (
                <p className="reply-body" dir="auto" lang={draft.language}>
                  {draft.text}
                </p>
              )}
            </div>
            {draft?.image && <SuggestedPicture {...draft.image} />}
            {topic && helper && (
              <p>{fill(t.suggestTopic, { topic: locale === 'ar' ? topic.nameAr : topic.nameEn, helper })}</p>
            )}
            {draft?.text && <Sources sources={draft.sources} />}
            {draft && (
              <SuggestTimes lookupMs={draft.lookupMs} totalMs={draft.totalMs} says={t.suggestTimes} />
            )}
            <div className="row">
              {!working && (
                <button type="button" className="quiet" onClick={() => void suggesting.ask(draft?.language)}>
                  {suggesting.fault ? t.retry : t.suggestAgain}
                </button>
              )}
              {draft?.text && (
                <button type="button" className="quiet" onClick={() => void suggesting.ask(other)}>
                  {other === 'ar' ? t.suggestInArabic : t.suggestInEnglish}
                </button>
              )}
            </div>
          </div>
          {long && (
            <p className="notice warning" role="alert">
              {t.suggestTooLong}
            </p>
          )}
          <div className="row">
            {draft?.text && (
              <button type="button" className="primary" onClick={() => setLong(!onUse(draft))}>
                {t.suggestUse}
              </button>
            )}
            {onPass && draft && topic?.team && helper && (
              <button type="button" className="quiet" disabled={busy} onClick={() => onPass(draft)}>
                {fill(t.suggestPass, { helper })}
              </button>
            )}
            <button type="button" className="text" onClick={() => suggesting.close()}>
              {draft ? t.suggestDiscard : t.close}
            </button>
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
}

/** The approved picture that goes out with a suggested reply. */
export function SuggestedPicture({ id, caption }: { id: string; caption: string }) {
  const t = useText();
  const address = usePictureAddress();
  return (
    <figure className="library-picture">
      <img src={address(id)} alt={caption} width={280} height={200} />
      <figcaption className="small">{t.suggestPicture}</figcaption>
    </figure>
  );
}

/** How long it took to read what is current, and to have the whole text ready. */
export function SuggestTimes({
  lookupMs,
  totalMs,
  says,
}: Pick<Draft, 'lookupMs' | 'totalMs'> & { says: string }) {
  const { locale } = usePreferences();
  const seconds = (ms: number) =>
    new Intl.NumberFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en', {
      ...{ style: 'unit', unit: 'second', unitDisplay: 'long' },
      maximumFractionDigits: ms < 100 ? 2 : 1,
    } as Intl.NumberFormatOptions).format(ms / 1000);
  return <p className="small muted">{fill(says, { lookup: seconds(lookupMs), total: seconds(totalMs) })}</p>;
}

export function Sources({ sources }: { sources: DraftSource[] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  if (!sources.length)
    return (
      <p className="small with-icon">
        <Icon name="alert" size={18} />
        <span>{t.suggestNoSources}</span>
      </p>
    );
  const about = (source: DraftSource) =>
    fill(
      source.kind === 'offer'
        ? source.from === 'site'
          ? t.sourceSite
          : source.version
            ? t.sourcePriceVersion
            : t.sourceCatalogue
        : t[kinds[source.kind]],
      { time: date(source.at), version: count(source.version ?? 1) },
    );
  return (
    <div className="stack tight small">
      <strong>{t.suggestSources}</strong>
      <ul className="history">
        {sources.map((source, index) => (
          <li key={index}>
            <bdi>{source.title}</bdi>
            <br />
            <span className="muted">
              {about(source)}
              {source.until && `, ${fill(t.sourceUntil, { time: date(source.until) })}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
