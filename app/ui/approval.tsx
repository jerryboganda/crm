'use client';

import * as m from 'motion/react-m';
import { type ReactNode, useId, useState } from 'react';
import type { Approved } from '../../src/knowledge';
import type { en } from '../language';
import { instantOf, localOf } from './clock';
import { Icon } from './icons';
import { serverNow } from './now';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { Fold } from './fold';
import { Empty } from './empty';
import { SearchBox, Segmented, State } from './toolbar';

type Label = keyof typeof en;

/**
 * Sends one change, keeps the new list on the screen and says that it was saved.
 * `onSaved` runs before the rest is fetched, so a form opened again at once is not cleared under somebody's hands.
 */
export function useApprove(path: string) {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object, onSaved?: () => void) => {
    cache.set(path, await post(path, action));
    onSaved?.();
    await refresh();
    notify('saved');
  };
}

export const usePictureAddress = () => {
  const { active } = useWorkspace();
  return (id: string) => `/api/library/${id}/view?workspace=${encodeURIComponent(active.id)}`;
};

/** Counts at this moment: begun, not ended and not replaced. */
export const isNow = ({ valid_from, valid_until, retired_at }: Approved, now = serverNow()) =>
  Date.parse(valid_from) <= now &&
  [valid_until, retired_at].every((end) => end === null || Date.parse(end) > now);

/** Began or not, it still counts for something. An ended or replaced one is only there to be looked up. */
export const isOver = ({ valid_until, retired_at }: Approved, now = serverNow()) =>
  [valid_until, retired_at].some((end) => end !== null && Date.parse(end) <= now);

/** What the fields below say, in the shape the server takes. */
export function approvalOf(fields: FormData, zone: string) {
  const moment = (name: string) => {
    const typed = String(fields.get(name) ?? '');
    return typed ? instantOf(typed, zone) : null;
  };
  return {
    ...(fields.get('language') && { language: fields.get('language') }),
    source: String(fields.get('source') ?? '').trim() || null,
    validFrom: moment('from'),
    validUntil: moment('until'),
  };
}

/**
 * What an approval can also say. Hardly any answer needs it, so one button brings it out, and a record that already
 * says something here opens with it. The fields stay in the form while they are out of sight.
 */
export function MoreFields({
  item,
  open,
  children,
}: {
  item?: Approved;
  open?: boolean;
  children?: ReactNode;
}) {
  const t = useText();
  const id = useId();
  const says =
    open || !!item?.source || !!item?.valid_until || (!!item && Date.parse(item.valid_from) > serverNow());
  const [shown, setShown] = useState(says);
  return (
    <div className="more-fields">
      <button
        type="button"
        className="text"
        aria-expanded={shown}
        aria-controls={id}
        onClick={() => setShown(!shown)}
      >
        <Icon name={shown ? 'minus' : 'plus'} size={20} />
        {t.approvalMore}
      </button>
      {!shown && <p className="hint">{t.approvalMoreHelp}</p>}
      <div id={id} className="stack" hidden={!shown}>
        {children}
        <ApprovalFields item={item} />
      </div>
    </div>
  );
}

/** Language, source and dates, the same for answers, links and pictures. */
function ApprovalFields({ item }: { item?: Approved }) {
  const t = useText();
  const { active } = useWorkspace();
  const local = (at: string | null | undefined) => (at ? localOf(at, active.time_zone) : '');
  // Only a start still to come is worth keeping. A change to anything else begins now.
  const from = item && Date.parse(item.valid_from) > serverNow() ? item.valid_from : null;
  return (
    <>
      <div className="fields">
        <label>
          {t.approvalLanguage}
          <select name="language" defaultValue={item?.language ?? ''}>
            <option value="">{t.approvalFromText}</option>
            <option value="en">{t.english}</option>
            <option value="ar">{t.arabic}</option>
            <option value="both">{t.approvalBoth}</option>
          </select>
        </label>
        <label>
          {t.approvalSource}
          <input name="source" dir="auto" maxLength={200} defaultValue={item?.source ?? ''} />
          <span className="hint">{t.approvalSourceHelp}</span>
        </label>
      </div>
      <div className="fields">
        <label>
          {t.approvalFrom}
          <input name="from" type="datetime-local" dir="ltr" defaultValue={local(from)} />
          <span className="hint">{t.approvalFromHelp}</span>
        </label>
        <label>
          {t.answerUntil}
          <input name="until" type="datetime-local" dir="ltr" defaultValue={local(item?.valid_until)} />
        </label>
      </div>
    </>
  );
}

/** Which customers get it. A language alone decides that for links and pictures, but any answer can be translated. */
const served = { en: 'approvalFor', ar: 'approvalFor', both: 'approvalForBoth' } as const;
const written = { en: 'approvalIn', ar: 'approvalIn', both: 'approvalInBoth' } as const;

/** Whether it counts now, in one sentence. */
export function ApprovalState({ item }: { item: Approved }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { valid_from: from, valid_until: until, retired_at: replaced } = item;
  const now = serverNow();
  const ended = !!until && Date.parse(until) <= now;
  const [tone, icon, said, at] = replaced
    ? (['off', 'history', 'approvalReplaced', replaced] as const)
    : Date.parse(from) > now
      ? (['wait', 'clock', 'approvalStarts', from] as const)
      : ended
        ? (['bad', 'alert', 'answerEnded', until] as const)
        : until
          ? (['good', 'check', 'answerUntilAt', until] as const)
          : (['good', 'check', 'approvalInUse', from] as const);
  return (
    <State tone={tone} icon={icon}>
      {fill(t[said], { time: date(at) })}
    </State>
  );
}

/** Who approved it, for whom, and where it comes from. */
export function ApprovalLines({ item, translated }: { item: Approved; translated?: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  return (
    <p className="small muted">
      {fill(t.answerVersion, {
        version: count(item.version),
        by: item.approved_by,
        time: date(item.approved_at),
      })}{' '}
      {fill(t[(translated ? written : served)[item.language]], {
        language: item.language === 'en' ? t.english : t.arabic,
      })}{' '}
      {item.source && fill(t.approvalCameFrom, { source: item.source })}
    </p>
  );
}

type Standing = 'all' | 'now' | 'over';

/** Finds a row in a long list by its words, and sets what has ended apart. A short list needs neither. */
export function useShelf<Row extends Approved>(
  rows: Row[],
  label: string,
  words: (row: Row) => (string | null)[],
) {
  const t = useText();
  const [typed, setTyped] = useState('');
  const [standing, setStanding] = useState<Standing>('all');
  const over = rows.filter((row) => isOver(row)).length;
  const wanted = typed.trim().toLocaleLowerCase();
  const long = rows.length >= 8;
  const chosen = long ? standing : 'all';
  const shown = rows.filter(
    (row) =>
      (chosen === 'all' || isOver(row) === (chosen === 'over')) &&
      (!long || !wanted || words(row).join(' ').toLocaleLowerCase().includes(wanted)),
  );
  const bar = long && (
    <div className="toolbar">
      <SearchBox label={label} placeholder={label} value={typed} onChange={setTyped} />
      {over > 0 && (
        <Segmented
          label={t.shelfWhich}
          value={standing}
          onChange={setStanding}
          options={[
            { value: 'all', label: t.quickAll, count: rows.length },
            { value: 'now', label: t.shelfNow, count: rows.length - over },
            { value: 'over', label: t.shelfOver, count: over },
          ]}
        />
      )}
    </div>
  );
  const none = rows.length > 0 && shown.length === 0 && (
    <Empty
      icon="search"
      title={t.recNone}
      action={
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setTyped('');
            setStanding('all');
          }}
        >
          {t.clearChoices}
        </button>
      }
    />
  );
  return { bar, none, shown };
}

/** Change, drawn the same in every one of these lists. */
export function ChangeFold({ name, children }: { name: string; children: ReactNode }) {
  const t = useText();
  return (
    <Fold
      icon="edit"
      label={
        <span>
          {t.change}
          <span className="sr-only">: {name}</span>
        </span>
      }
    >
      {children}
    </Fold>
  );
}

/** One approved thing in its list. Only the newest version can be changed or retired. */
export function ApprovedRow({ children, over }: { children: ReactNode; over?: boolean }) {
  return (
    <m.li
      className="stack tight rehearsal-row"
      data-over={over ? '' : undefined}
      layout="position"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
    >
      {children}
    </m.li>
  );
}

export function RetireButton({
  item,
  name,
  detail,
  onRetire,
}: {
  item: Approved;
  name: string;
  detail: Label;
  onRetire: () => Promise<void>;
}) {
  const t = useText();
  const { busy, run, ask } = useWorkspace();
  return (
    <button
      type="button"
      className="danger"
      disabled={busy}
      onClick={() =>
        void ask({
          title: `\u2068${name}\u2069`,
          detail: t[Date.parse(item.valid_from) > serverNow() ? 'approvalDrop' : detail],
          confirm: t.answerRetire,
        }).then((agreed) => {
          if (agreed) void run(onRetire);
        })
      }
    >
      {t.answerRetire}
    </button>
  );
}

/** The items for sale to choose one from. One that is no longer sold stays while the record names it. */
export function ProductChoice({ value, name }: { value?: string | null; name?: string | null }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const gone = value && !snapshot.products.some(({ id }) => id === value);
  return (
    <select name="product" defaultValue={value ?? ''}>
      <option value="">{t.noOneItem}</option>
      {gone && <option value={value}>{name}</option>}
      {snapshot.products.map((product) => (
        <option key={product.id} value={product.id}>
          {product.name}
        </option>
      ))}
    </select>
  );
}
