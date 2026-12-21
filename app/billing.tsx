'use client';

import { useEffect, useState } from 'react';
import type { BillingView } from '../src/billing';

const text = {
  en: {
    title: 'Plan and trial',
    terms: 'Core demo · 14-day trial · no charges or automatic renewal',
    loading: 'Loading plan…',
    error: 'Could not load or save the plan. Try again.',
    usage: 'Active seats',
    remaining: 'Available seats',
    start: 'Start trial',
    starts: 'Started',
    ends: 'Ends',
    ended: 'Trial ended',
    active: 'Trial active',
    allowance: 'Seat allowance',
    save: 'Save allowance',
    cap: 'Keep at least as many seats as are currently active.',
    saved: 'Seat allowance saved.',
    policy:
      'Existing members keep demo access after the trial. Number and paid subscription settings are unavailable.',
    reload: 'Refresh plan',
  },
  ar: {
    title: 'الخطة والفترة التجريبية',
    terms: 'عرض الخطة الأساسية · ١٤ يومًا تجريبيًا · بلا رسوم أو تجديد تلقائي',
    loading: 'جارٍ تحميل الخطة…',
    error: 'تعذّر تحميل الخطة أو حفظها. حاول مرة أخرى.',
    usage: 'المقاعد المفعّلة',
    remaining: 'المقاعد المتاحة',
    start: 'بدء الفترة التجريبية',
    starts: 'بدأت',
    ends: 'تنتهي',
    ended: 'انتهت الفترة التجريبية',
    active: 'الفترة التجريبية نشطة',
    allowance: 'عدد المقاعد المسموح به',
    save: 'حفظ الحد المسموح',
    cap: 'يجب ألا يقل الحد عن عدد المقاعد المفعّلة حاليًا.',
    saved: 'تم حفظ الحد المسموح للمقاعد.',
    policy:
      'يحتفظ الأعضاء الحاليون بالدخول إلى العرض بعد انتهاء الفترة. إعدادات الأرقام والاشتراك المدفوع غير متاحة.',
    reload: 'تحديث الخطة',
  },
};

const endpoint = '/api/billing/trial';

export default function Billing({
  workspace,
  locale,
  timeZone,
}: {
  workspace: string;
  locale: 'en' | 'ar';
  timeZone: string;
}) {
  const t = text[locale];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ workspace: string; value: BillingView }>();
  const [notice, setNotice] = useState<'cap' | 'error' | 'saved'>();
  const view = result?.workspace === workspace ? result.value : undefined;
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy(true);
    setNotice(undefined);
    fetch(endpoint, { headers: { 'x-workspace': workspace }, cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Trial unavailable');
        const value: BillingView = await response.json();
        if (!controller.signal.aborted) setResult({ workspace, value });
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [open, refresh, workspace]);

  return (
    <details className="card priority" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.title}</summary>
      {open && (
        <div className="stack" aria-busy={busy}>
          <p>{t.terms}</p>
          {busy && <p role="status">{t.loading}</p>}
          {notice && <p role={notice === 'saved' ? 'status' : 'alert'}>{t[notice]}</p>}
          {view && (
            <>
              <p>
                {t.usage} · {number.format(view.seatsUsed)}
              </p>
              {view.trial && (
                <>
                  <p className="flag">{t[view.trial.status]}</p>
                  <p>
                    {t.starts} · <bdi>{date.format(new Date(view.trial.startedAt))}</bdi>
                  </p>
                  <p>
                    {t.ends} · <bdi>{date.format(new Date(view.trial.endsAt))}</bdi>
                  </p>
                  <p>
                    {t.remaining} · {number.format(Math.max(0, view.trial.seatLimit - view.seatsUsed))}
                  </p>
                </>
              )}
              <form
                className="stack"
                key={view.trial?.seatLimit ?? 'unstarted'}
                onSubmit={async (event) => {
                  event.preventDefault();
                  const seats = Number(new FormData(event.currentTarget).get('seatLimit'));
                  setBusy(true);
                  setNotice(undefined);
                  try {
                    const response = await fetch(endpoint, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json', 'x-workspace': workspace },
                      body: JSON.stringify({ action: view.trial ? 'seat-limit' : 'start', seatLimit: seats }),
                    });
                    const data = await response.json();
                    if (!response.ok) {
                      setNotice(data.error === 'seatLimit' ? 'cap' : 'error');
                      return;
                    }
                    setResult({ workspace, value: data });
                    setNotice('saved');
                  } catch {
                    setNotice('error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  {t.allowance}
                  <input
                    name="seatLimit"
                    type="number"
                    min={Math.max(1, view.seatsUsed)}
                    max={100}
                    step={1}
                    required
                    defaultValue={view.trial?.seatLimit ?? Math.max(3, view.seatsUsed)}
                  />
                </label>
                <button className="quiet" disabled={busy}>
                  {view.trial ? t.save : t.start}
                </button>
              </form>
            </>
          )}
          <button className="quiet" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>
            {t.reload}
          </button>
          <p className="small muted">{t.policy}</p>
        </div>
      )}
    </details>
  );
}
