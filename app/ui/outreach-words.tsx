'use client';

import { flushSync } from 'react-dom';
import type { Field, Language, OutreachKind } from '../../src/outreach-text';
import type { en } from '../language';
import { useText } from './preferences';

type Label = keyof typeof en;

export const flowNames: Record<OutreachKind, Label> = {
  unanswered: 'flowUnanswered',
  interested: 'flowInterested',
  'offer-sent': 'flowOfferSent',
  'awaiting-payment': 'flowAwaiting',
  'abandoned-checkout': 'flowAbandoned',
  survey: 'flowSurvey',
  manual: 'flowManual',
  broadcast: 'broadcasts',
  rule: 'flowRule',
  agreed: 'flowAgreed',
};
export const fieldLabels: Record<Field, Label> = {
  name: 'fieldName',
  business: 'fieldBusiness',
  offer: 'fieldOffer',
  amount: 'fieldAmount',
  link: 'fieldLink',
  date: 'wordDate',
};

/** Puts a reason code from the server into words. */
export function useReason() {
  const t = useText();
  return (code: string | null, workflow?: OutreachKind) => {
    // A day that somebody counts to goes stale sooner than a silence.
    const key = `why_${code}${code === 'tooLate' && workflow === 'rule' ? 'Rule' : ''}`;
    return code && key in t ? t[key as Label] : '';
  };
}

/** A message with the words that can be put in it by name. The new word lands where the cursor was. */
export function WordingField({
  label,
  language,
  fields,
  names = fieldLabels,
  required = true,
  most = 1000,
  value,
  onChange,
}: {
  label: string;
  language?: Language;
  fields: readonly string[];
  /** What each word is called on its button. */
  names?: Record<string, Label>;
  required?: boolean;
  most?: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useText();
  return (
    <div className="stack tight">
      <label>
        {label}
        <textarea
          rows={3}
          required={required}
          maxLength={most}
          dir={language ? (language === 'ar' ? 'rtl' : 'ltr') : 'auto'}
          lang={language}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <div className="row" role="group" aria-label={`${t.putIn}: ${label}`}>
        <span className="small muted" aria-hidden="true">
          {t.putIn}
        </span>
        {fields.map((field) => (
          <button
            key={field}
            type="button"
            className="text put-in"
            onClick={(event) => {
              const area = event.currentTarget
                .closest('.stack')!
                .querySelector<HTMLTextAreaElement>('textarea')!;
              const { selectionStart: from, selectionEnd: to } = area;
              const word = `{${field}}`;
              // Written at once, so a key pressed right after this lands behind the new word.
              flushSync(() => onChange(`${value.slice(0, from)}${word}${value.slice(to)}`));
              area.focus();
              area.setSelectionRange(from + word.length, from + word.length);
            }}
          >
            {t[names[field]]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The message as the customer will see it. */
export function Bubble({ text, language, label }: { text: string; language?: Language; label?: string }) {
  return (
    <div className="stack tight">
      {label && <span className="small muted">{label}</span>}
      <p
        className="message outgoing bubble"
        dir={language ? (language === 'ar' ? 'rtl' : 'ltr') : 'auto'}
        lang={language}
      >
        {text}
      </p>
    </div>
  );
}
