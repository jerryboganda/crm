'use client';

import { Fragment, useEffect, useId, useState } from 'react';
import type { ConsentView } from '../../src/consent';
import type { Contact } from '../../src/records';
import { Fold } from './fold';
import { Icon } from './icons';
import { useChannelName, usePreferences } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { State } from './toolbar';

const text = {
  en: {
    title: 'Outreach consent',
    marketing: 'Marketing',
    'sales-followup': 'Sales follow-up',
    ads: 'Reporting purchases to ad platforms',
    'opt-in': 'Opted in',
    'opt-out': 'Opted out',
    'ads-opt-in': 'Opted in',
    'ads-opt-out': 'Opted out',
    unknown: 'No confirmed consent',
    purpose: 'Purpose',
    status: 'Confirmed choice',
    choose: 'Select a choice',
    source: 'How was this verified? Use a short source or reference.',
    save: 'Record consent',
    saved: 'Consent recorded.',
    loading: 'Loading consent…',
    error: 'Could not load or save consent.',
    verified: 'Verified',
    recorded: 'Recorded',
    history: 'Recent consent history',
    policy:
      'Every automatic follow-up checks this first. Recording consent sends no messages. The answer about ad platforms decides only whether a purchase may be reported to them.',
    customer: 'The customer asked in this conversation',
    link: 'The customer used the link in an email',
    each: 'Each answer belongs to one chat. A refusal in any chat stops automatic messages in all of them. A refusal about ad platforms in any chat keeps all purchases from them.',
    record: 'Record or read answers',
  },
  ar: {
    title: 'الموافقة على التواصل',
    marketing: 'التسويق',
    'sales-followup': 'متابعة المبيعات',
    ads: 'إبلاغ منصات الإعلان بالمشتريات',
    'opt-in': 'وافق على التواصل',
    'opt-out': 'رفض التواصل',
    'ads-opt-in': 'وافق على الإبلاغ',
    'ads-opt-out': 'رفض الإبلاغ',
    unknown: 'لا توجد موافقة مؤكدة',
    purpose: 'الغرض',
    status: 'الاختيار المؤكد',
    choose: 'اختر الحالة',
    source: 'كيف تم التحقق؟ أدخل مصدرًا مختصرًا أو مرجعًا.',
    save: 'تسجيل الموافقة',
    saved: 'تم تسجيل الموافقة.',
    loading: 'جارٍ تحميل الموافقة…',
    error: 'تعذّر تحميل الموافقة أو حفظها.',
    verified: 'تاريخ التحقق',
    recorded: 'تاريخ التسجيل',
    history: 'سجل الموافقة الأخير',
    policy:
      'تُراجَع هذه الموافقة قبل كل متابعة تلقائية. تسجيلها لا يرسل أي رسائل. أما الإجابة عن منصات الإعلان فتحدد فقط إمكان إبلاغها بالمشتريات.',
    customer: 'طلب العميل ذلك في هذه المحادثة',
    link: 'استخدم العميل الرابط في رسالة بريد',
    each: 'كل إجابة تخص محادثة واحدة. الرفض في أي محادثة يوقف الرسائل التلقائية فيها كلها. ورفض إبلاغ منصات الإعلان في أي محادثة يمنع إبلاغها بأي مشتريات.',
    record: 'سجّل الإجابات أو اقرأها',
  },
};
const purposes = ['marketing', 'sales-followup', 'ads'] as const;
/** Arabic says what the answer was about, and being reported is something else than being written to. */
const answerKey = (purpose: (typeof purposes)[number], status: 'opt-in' | 'opt-out') =>
  purpose === 'ads' ? (`ads-${status}` as const) : status;

export default function Consent({
  workspace,
  conversation,
  locale,
  timeZone,
  title,
  onSaved,
}: {
  workspace: string;
  conversation: string;
  locale: 'en' | 'ar';
  timeZone: string;
  /** What the closed box says, when the heading is already above it. */
  title?: string;
  onSaved?: () => void;
}) {
  const t = text[locale];
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState<(typeof purposes)[number]>('marketing');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'error' | 'saved'>();
  const [result, setResult] = useState<{ scope: string; value: ConsentView }>();
  const endpoint = `/api/consent?conversation=${encodeURIComponent(conversation)}`;
  const scope = `${workspace}:${conversation}`;
  const view = result?.scope === scope ? result.value : undefined;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy(true);
    setNotice(undefined);
    fetch(endpoint, { headers: { 'x-workspace': workspace }, cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Consent unavailable');
        const value: ConsentView = await response.json();
        if (!controller.signal.aborted) setResult({ scope, value });
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [endpoint, open, scope, workspace]);

  return (
    <Fold label={title ?? t.title} icon="shield" look="text" onToggle={setOpen}>
      {open && (
        <div className="stack" aria-busy={busy}>
          <p className="small muted">{t.policy}</p>
          {busy && <p role="status">{t.loading}</p>}
          {notice && <p role={notice === 'error' ? 'alert' : 'status'}>{t[notice]}</p>}
          {view && (
            <>
              {purposes.map((purpose) => (
                <p key={purpose}>
                  <strong>{t[purpose]}</strong> ·{' '}
                  <Answer status={view.current[purpose]?.status ?? null}>
                    {view.current[purpose] ? t[answerKey(purpose, view.current[purpose].status)] : t.unknown}
                  </Answer>
                </p>
              ))}
              <form
                className="stack"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const fields = new FormData(form);
                  setBusy(true);
                  setNotice(undefined);
                  try {
                    const response = await fetch(endpoint, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json', 'x-workspace': workspace },
                      body: JSON.stringify(Object.fromEntries(fields)),
                    });
                    if (!response.ok) throw new Error('Consent unavailable');
                    setResult({ scope, value: await response.json() });
                    form.reset();
                    setPurpose('marketing');
                    setNotice('saved');
                    onSaved?.();
                  } catch {
                    setNotice('error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  {t.purpose}
                  <select
                    name="purpose"
                    value={purpose}
                    onChange={(event) => setPurpose(event.target.value as typeof purpose)}
                  >
                    {purposes.map((purpose) => (
                      <option key={purpose} value={purpose}>
                        {t[purpose]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t.status}
                  <select name="status" required defaultValue="">
                    <option value="" disabled>
                      {t.choose}
                    </option>
                    <option value="opt-in">{t[answerKey(purpose, 'opt-in')]}</option>
                    <option value="opt-out">{t[answerKey(purpose, 'opt-out')]}</option>
                  </select>
                </label>
                <label>
                  {t.source}
                  <input name="source" required maxLength={200} />
                </label>
                <button className="quiet" disabled={busy}>
                  {t.save}
                </button>
              </form>
              {view.history.length > 0 && (
                <section>
                  <h4>{t.history}</h4>
                  <ul className="lines">
                    {view.history.map((entry) => (
                      <li key={entry.id}>
                        <p>
                          {t[entry.purpose]} · {t[answerKey(entry.purpose, entry.status)]} ·{' '}
                          {entry.byLink ? t.link : entry.recordedBy === null ? t.customer : entry.source}
                        </p>
                        <p className="small muted">
                          {t.verified} <bdi>{date.format(new Date(entry.verifiedAt))}</bdi> · {t.recorded}{' '}
                          <bdi>{date.format(new Date(entry.recordedAt))}</bdi>
                          {entry.recordedBy && ` · ${entry.recordedBy}`}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </Fold>
  );
}

/** A yes, a no and no answer at all look different before anybody reads them. */
function Answer({ status, children }: { status: 'opt-in' | 'opt-out' | null; children: string }) {
  return (
    <State
      tone={status === 'opt-in' ? 'good' : status === 'opt-out' ? 'bad' : 'off'}
      icon={status === 'opt-out' ? 'close' : undefined}
    >
      {children}
    </State>
  );
}

/** The latest answer of each chat for each purpose. There is no answer for the customer as a whole. */
export function ConsentByChat({ chats }: { chats: Contact['conversations'] }) {
  const heading = useId();
  const channelName = useChannelName();
  const readOnly = useReadOnly();
  const { locale } = usePreferences();
  const { active, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const t = text[locale];
  if (!chats.length) return null;
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading}>{t.title}</h3>
      <p className="small muted">{t.each}</p>
      <ul className="lines">
        {chats.map(({ id, channel, number, subject, preview, at, consent }) => (
          <li key={id} className="stack tight line-field">
            <strong className="drawn-line">
              <Icon name="chat" size={18} />
              <bdi>{channelName(channel)}</bdi>
              {number && (
                <>
                  {' · '}
                  <bdi dir="ltr">{number}</bdi>
                </>
              )}
            </strong>
            <span className="small muted">
              {(subject ?? preview) && (
                <>
                  <bdi>{subject ?? preview}</bdi> ·{' '}
                </>
              )}
              <time dateTime={at}>{date(at)}</time>
            </span>
            <dl className="facts is-roomy">
              {purposes.map((purpose) => (
                <Fragment key={purpose}>
                  <dt>{t[purpose]}</dt>
                  <dd>
                    <Answer status={consent[purpose]}>
                      {consent[purpose] ? t[answerKey(purpose, consent[purpose])] : t.unknown}
                    </Answer>
                  </dd>
                </Fragment>
              ))}
            </dl>
            {!readOnly && (
              <Consent
                workspace={active.id}
                conversation={id}
                locale={locale}
                timeZone={active.time_zone}
                title={`${t.record}: ${number ? `\u2066${number}\u2069` : channelName(channel)}`}
                onSaved={() => void refresh()}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
