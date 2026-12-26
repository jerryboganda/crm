'use client';

import * as m from 'motion/react-m';
import type { ReactNode } from 'react';
import type { Approved } from '../../src/knowledge';
import type { en } from '../language';
import { instantOf, localOf } from './clock';
import { serverNow } from './now';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

type Label = keyof typeof en;

/** Sends one change, keeps the new list on the screen and says that it was saved. */
export function useApprove(path: string) {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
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

/** Language, source and dates, the same for answers, links and pictures. */
export function ApprovalFields({ item }: { item?: Approved }) {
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

/** Whether it counts now, who approved it and where it comes from. */
export function ApprovalLines({ item, translated }: { item: Approved; translated?: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const { valid_from: from, valid_until: until, retired_at: replaced } = item;
  const now = serverNow();
  const ended = !!until && Date.parse(until) <= now;
  const said: [Label, string] | null = replaced
    ? ['approvalReplaced', replaced]
    : Date.parse(from) > now
      ? ['approvalStarts', from]
      : until
        ? [ended ? 'answerEnded' : 'answerUntilAt', until]
        : null;
  return (
    <>
      {said && (
        <p className={ended && !replaced ? 'notice warning' : 'small'}>
          {fill(t[said[0]], { time: date(said[1]) })}
        </p>
      )}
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
    </>
  );
}

/** One approved thing in its list. Only the newest version can be changed or retired. */
export function ApprovedRow({ children }: { children: ReactNode }) {
  return (
    <m.li
      className="stack tight rehearsal-row"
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

export function LoadFault({ label, onRetry }: { label: string; onRetry: () => void }) {
  const t = useText();
  return (
    <div role="alert" className="stack tight">
      <p>{label}</p>
      <div>
        <button type="button" className="quiet" onClick={onRetry}>
          {t.retry}
        </button>
      </div>
    </div>
  );
}
