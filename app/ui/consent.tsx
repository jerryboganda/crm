'use client';

import { useEffect, useState } from 'react';
import type { ConsentView } from '../../src/consent';

const text = {
  en: {
    title: 'Outreach consent',
    marketing: 'Marketing',
    'sales-followup': 'Sales follow-up',
    'opt-in': 'Opted in',
    'opt-out': 'Opted out',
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
    policy: 'Every automatic follow-up checks this first. Recording consent sends no messages.',
    customer: 'The customer asked in this conversation',
    link: 'The customer used the link in an email',
  },
  ar: {
    title: 'الموافقة على التواصل',
    marketing: 'التسويق',
    'sales-followup': 'متابعة المبيعات',
    'opt-in': 'وافق على التواصل',
    'opt-out': 'رفض التواصل',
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
    policy: 'تُراجَع هذه الموافقة قبل كل متابعة تلقائية. تسجيلها لا يرسل أي رسائل.',
    customer: 'طلب العميل ذلك في هذه المحادثة',
    link: 'استخدم العميل الرابط في رسالة بريد',
  },
};
const purposes = ['marketing', 'sales-followup'] as const;

export default function Consent({
  workspace,
  conversation,
  locale,
  timeZone,
}: {
  workspace: string;
  conversation: string;
  locale: 'en' | 'ar';
  timeZone: string;
}) {
  const t = text[locale];
  const [open, setOpen] = useState(false);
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
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.title}</summary>
      {open && (
        <div className="stack" aria-busy={busy}>
          <p className="small muted">{t.policy}</p>
          {busy && <p role="status">{t.loading}</p>}
          {notice && <p role={notice === 'error' ? 'alert' : 'status'}>{t[notice]}</p>}
          {view && (
            <>
              {purposes.map((purpose) => (
                <p key={purpose}>
                  <strong>{t[purpose]}</strong> · {t[view.current[purpose]?.status ?? 'unknown']}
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
                    setNotice('saved');
                  } catch {
                    setNotice('error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  {t.purpose}
                  <select name="purpose">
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
                    <option value="opt-in">{t['opt-in']}</option>
                    <option value="opt-out">{t['opt-out']}</option>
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
                          {t[entry.purpose]} · {t[entry.status]} ·{' '}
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
    </details>
  );
}
