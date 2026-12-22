'use client';

import { useEffect, useState } from 'react';
import type { Overview } from '../src/reporting';

const messages = {
  en: {
    title: 'Manager reports',
    from: 'From',
    through: 'Through',
    group: 'Group by',
    daily: 'Day',
    weekly: 'Week',
    channel: 'Channel',
    all: 'All channels',
    apply: 'Apply filters',
    loading: 'Loading report…',
    error: 'The report could not load. Try a span of up to 93 days.',
    asOf: 'As of',
    conversion: '30-day conversion',
    opportunities: 'Opportunities',
    converted: 'Converted',
    provisional: 'Still within the 30-day window',
    enquiries: 'New enquiries',
    replies: 'First human replies',
    sample: 'Replies measured',
    mean: 'Mean',
    median: 'Median',
    minutes: 'min',
    unanswered: 'Awaiting a human reply',
    oldest: 'Oldest unanswered',
    overdue: 'Overdue follow-ups',
    receipts: 'Settled receipts',
    paid: 'Paid orders',
    due: 'Follow-ups due',
    gross: 'Gross',
    refunds: 'Confirmed refunds',
    net: 'Net before fees',
    responseTimes: 'First response distribution in minutes',
    activity: 'Activity by period',
    period: 'Period start',
    staff: 'Staff member',
    staffSales: 'Sales by credited staff member',
    staffConversion: 'Conversion by credited staff member',
    staffReplies: 'Response time by staff member',
    noData: 'No data',
    unassigned: 'Unassigned',
    empty: 'No activity matches these filters.',
    unavailable: 'Campaign attribution, ad return, quality and satisfaction evidence are unavailable.',
    current: 'Unanswered and overdue counts reflect the current inbox.',
    financeNote:
      'Receipts use settlement dates and include confirmed refunds through report time. Currency totals stay separate.',
  },
  ar: {
    title: 'تقارير المدير',
    from: 'من',
    through: 'حتى',
    group: 'التجميع حسب',
    daily: 'اليوم',
    weekly: 'الأسبوع',
    channel: 'القناة',
    all: 'جميع القنوات',
    apply: 'تطبيق الفلاتر',
    loading: 'جارٍ تحميل التقرير…',
    error: 'تعذّر تحميل التقرير. اختر نطاقًا لا يتجاوز ٩٣ يومًا.',
    asOf: 'آخر تحديث',
    conversion: 'التحويل خلال ٣٠ يومًا',
    opportunities: 'الفرص',
    converted: 'الفرص المدفوعة',
    provisional: 'فرص ما زالت ضمن فترة الثلاثين يومًا',
    enquiries: 'استفسارات جديدة',
    replies: 'الردود البشرية الأولى',
    sample: 'الردود التي تم قياسها',
    mean: 'المتوسط',
    median: 'الوسيط',
    minutes: 'دقيقة',
    unanswered: 'في انتظار رد بشري',
    oldest: 'أقدم استفسار بلا رد',
    overdue: 'المتابعات المتأخرة',
    receipts: 'المتحصلات المسوّاة',
    paid: 'الطلبات المدفوعة',
    due: 'المتابعات المستحقة',
    gross: 'الإجمالي',
    refunds: 'المبالغ المستردة المؤكدة',
    net: 'الصافي قبل الرسوم',
    responseTimes: 'توزيع زمن الرد الأول بالدقائق',
    activity: 'النشاط حسب الفترة',
    period: 'بداية الفترة',
    staff: 'الموظف',
    staffSales: 'المبيعات حسب الموظف المسجلة باسمه',
    staffConversion: 'التحويل حسب الموظف المسجلة باسمه الفرصة',
    staffReplies: 'زمن الرد حسب الموظف',
    noData: 'لا توجد بيانات',
    unassigned: 'غير مسند',
    empty: 'لا يوجد نشاط يطابق هذه الفلاتر.',
    unavailable: 'لا تتوفر بيانات مصادر الحملات أو العائد الإعلاني أو الجودة أو رضا العملاء.',
    current: 'تعكس أعداد الاستفسارات بلا رد والمتابعات المتأخرة حالة الصندوق الحالية.',
    financeNote:
      'تُعرض المتحصلات حسب تاريخ التسوية مع المبالغ المستردة المؤكدة حتى وقت التقرير. تُعرض كل عملة على حدة.',
  },
};

const table: React.CSSProperties = { width: '100%', borderSpacing: 0, textAlign: 'start' };
const cell: React.CSSProperties = {
  textAlign: 'start',
  padding: '0.45rem',
  borderBottom: '1px solid var(--line)',
};

function ReportTable({
  title,
  headings,
  rows,
}: {
  title: string;
  headings: string[];
  rows: { key: string; values: React.ReactNode[] }[];
}) {
  return (
    <section aria-label={title} style={{ overflowX: 'auto' }} tabIndex={0}>
      <table style={table}>
        <caption style={{ textAlign: 'start', fontWeight: 650 }}>{title}</caption>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th style={cell} scope="col" key={heading}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, values }) => (
            <tr key={key}>
              <th style={cell} scope="row">
                {values[0]}
              </th>
              {values.slice(1).map((value, index) => (
                <td style={cell} key={headings[index + 1]}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function Reporting({ workspace, locale }: { workspace: string; locale: 'en' | 'ar' }) {
  const t = messages[locale];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loaded, setLoaded] = useState<{ workspace: string; report?: Overview }>();
  const report = loaded?.workspace === workspace ? loaded.report : undefined;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy(true);
    fetch(`/api/reports/overview?${query}`, {
      cache: 'no-store',
      headers: { 'x-workspace': workspace },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Report unavailable');
        const report: Overview = await response.json();
        if (!controller.signal.aborted) setLoaded({ workspace, report });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ workspace });
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [open, query, refresh, workspace]);

  const num = new Intl.NumberFormat(locale);
  const count = (value: number) => num.format(value);
  const minutes = (value: number | null) =>
    value === null
      ? t.noData
      : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value / 60)} ${t.minutes}`;
  const day = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
  const time = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: report?.timeZone,
    }).format(new Date(value));
  const money = (minor: string, currency: string) => {
    const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
    const fraction = formatter.resolvedOptions().maximumFractionDigits ?? 0;
    if (!fraction) return formatter.format(BigInt(minor));
    const digits = minor.replace(/^-/, '').padStart(fraction + 1, '0');
    const whole = BigInt(digits.slice(0, -fraction));
    const signed = minor.startsWith('-') ? (whole === 0n ? -0 : -whole) : whole;
    const remainder = new Intl.NumberFormat(locale, {
      useGrouping: false,
      minimumIntegerDigits: fraction,
    }).format(BigInt(digits.slice(-fraction)));
    return formatter
      .formatToParts(signed)
      .map((part) => (part.type === 'fraction' ? remainder : part.value))
      .join('');
  };

  return (
    <details className="card priority" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.title}</summary>
      {open && (
        <div className="stack" aria-busy={busy}>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              const params = new URLSearchParams();
              for (const [key, value] of new FormData(event.currentTarget))
                if (typeof value === 'string' && value) params.set(key, value);
              setQuery(params.toString());
              setRefresh((index) => index + 1);
            }}
          >
            <label>
              {t.from}
              <input name="from" type="date" defaultValue={report?.from ?? ''} />
            </label>
            <label>
              {t.through}
              <input name="through" type="date" defaultValue={report?.through ?? ''} />
            </label>
            <label>
              {t.group}
              <select name="grain">
                <option value="day">{t.daily}</option>
                <option value="week">{t.weekly}</option>
              </select>
            </label>
            <label>
              {t.channel}
              <select name="channel">
                <option value="">{t.all}</option>
                {report?.channels.map((channel) => (
                  <option key={channel}>{channel}</option>
                ))}
              </select>
            </label>
            <button className="quiet" type="submit" disabled={busy}>
              {t.apply}
            </button>
          </form>
          {busy && <p role="status">{t.loading}</p>}
          {!busy && loaded?.workspace === workspace && !report && <p role="alert">{t.error}</p>}
          {report && (
            <>
              <p className="muted small">
                {day(report.from)} – {day(report.through)} · {t.asOf} {time(report.generatedAt)} ·{' '}
                <bdi>{report.timeZone}</bdi>
              </p>
              <div className="customer-grid">
                <div className="card stack">
                  <h2>{t.conversion}</h2>
                  <strong className="total">
                    {report.conversion.opportunities === 0
                      ? t.noData
                      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
                          report.conversion.converted / report.conversion.opportunities,
                        )}
                  </strong>
                  <p className="small">
                    {count(report.conversion.converted)} {t.converted} /{' '}
                    {count(report.conversion.opportunities)} {t.opportunities}
                  </p>
                  {report.conversion.provisional > 0 && (
                    <p className="small muted">
                      {t.provisional} · {count(report.conversion.provisional)}
                    </p>
                  )}
                </div>
                <div className="card stack">
                  <h2>{t.replies}</h2>
                  <p>
                    {t.mean} · {minutes(report.firstReply.meanSeconds)} · {t.median} ·{' '}
                    {minutes(report.firstReply.medianSeconds)}
                  </p>
                  <p className="small muted">
                    {t.sample} · {count(report.firstReply.replies)}
                  </p>
                  <p className="small" aria-label={t.responseTimes}>
                    <bdi>&lt;5 · {count(report.firstReply.under5Minutes)}</bdi> /{' '}
                    <bdi>5–&lt;15 · {count(report.firstReply.under15Minutes)}</bdi> /{' '}
                    <bdi>15–&lt;60 · {count(report.firstReply.under60Minutes)}</bdi> /{' '}
                    <bdi>≥60 · {count(report.firstReply.atLeast60Minutes)}</bdi>
                  </p>
                </div>
              </div>
              <p className="small">
                {t.unanswered} · {count(report.pending.unanswered)} · {t.overdue} ·{' '}
                {count(report.pending.overdueTasks)}
              </p>
              {report.pending.oldestUnansweredAt && (
                <p className="small">
                  {t.oldest} · {time(report.pending.oldestUnansweredAt)}
                </p>
              )}
              <p className="muted small">{t.current}</p>
              <ReportTable
                title={t.activity}
                headings={[t.period, t.enquiries, t.opportunities, t.paid, t.due]}
                rows={report.buckets.map((row) => ({
                  key: row.date,
                  values: [
                    day(row.date),
                    count(row.enquiries),
                    count(row.opportunities),
                    count(row.settledOrders),
                    count(row.followupsDue),
                  ],
                }))}
              />
              {report.receipts.length ? (
                <ReportTable
                  title={t.receipts}
                  headings={[t.net, t.paid, t.gross, t.refunds]}
                  rows={report.receipts.map((row) => ({
                    key: row.currency,
                    values: [
                      <bdi>{money(row.netMinor, row.currency)}</bdi>,
                      count(row.orders),
                      <bdi>{money(row.grossMinor, row.currency)}</bdi>,
                      <bdi>{money(row.refundsMinor, row.currency)}</bdi>,
                    ],
                  }))}
                />
              ) : (
                <p className="small">
                  {t.receipts} · {t.empty}
                </p>
              )}
              <p className="muted small">{t.financeNote}</p>
              {report.staffReceipts.length > 0 && (
                <ReportTable
                  title={t.staffSales}
                  headings={[t.staff, t.paid, t.net]}
                  rows={report.staffReceipts.map((row) => ({
                    key: `${row.staffId}:${row.currency}`,
                    values: [
                      row.staffName ?? t.unassigned,
                      count(row.orders),
                      <bdi>{money(row.netMinor, row.currency)}</bdi>,
                    ],
                  }))}
                />
              )}
              {report.staffConversion.length > 0 && (
                <ReportTable
                  title={t.staffConversion}
                  headings={[t.staff, t.converted, t.opportunities, t.provisional]}
                  rows={report.staffConversion.map((row) => ({
                    key: row.staffId ?? 'unassigned',
                    values: [
                      row.staffName ?? t.unassigned,
                      count(row.converted),
                      count(row.opportunities),
                      count(row.provisional),
                    ],
                  }))}
                />
              )}
              {report.staffReplies.length > 0 && (
                <ReportTable
                  title={t.staffReplies}
                  headings={[t.staff, t.sample, t.mean, t.median]}
                  rows={report.staffReplies.map((row) => ({
                    key: row.staffId ?? 'unassigned',
                    values: [
                      row.staffName ?? t.unassigned,
                      count(row.replies),
                      minutes(row.meanSeconds),
                      minutes(row.medianSeconds),
                    ],
                  }))}
                />
              )}
              <p className="muted small">{t.unavailable}</p>
            </>
          )}
        </div>
      )}
    </details>
  );
}
