'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { CatalogueIssue, CatalogueMapping, CataloguePreview } from '../../src/catalogue-import';
import { useFormats } from './session';

const fields = ['sku', 'name', 'price'] as const;
const empty: CatalogueMapping = { sku: '', name: '', price: '' };
const copy = {
  en: {
    title: 'Import catalogue CSV',
    file: 'Choose a CSV file',
    help: 'Up to 100 products and 24 KB. Use columns for SKU, name and price (for example, 12.99). A stock column is optional.',
    columns: 'Match columns',
    sku: 'SKU',
    name: 'Name',
    price: 'Price',
    stock: 'Stock',
    noStock: 'The file has no stock column',
    managed: 'Your website controls this product. Change it there.',
    select: 'Choose a column',
    preview: 'Preview',
    commit: 'Import products',
    pending: 'Working…',
    invalidFile: 'Choose a valid UTF-8 CSV file under 24 KB.',
    stale: 'The catalogue changed. Preview the file again before importing.',
    failed: 'The import could not be completed.',
    ready: 'Preview of product changes',
    change: 'Change',
    add: 'Add',
    update: 'Update',
    unchanged: 'Unchanged',
    completed: 'Products changed',
    record: 'CSV record',
    malformed: 'The CSV format is invalid. Check quoting and consistent columns.',
    headers: 'Use distinct and nonempty column headers.',
    mapping: 'Match each product field to a different column.',
    empty: 'The file has no products.',
    limit: 'Use at most 100 product rows.',
    formula: 'Enter plain text without a formula prefix.',
    value: 'This field is invalid.',
    duplicate: 'The SKU repeats in this file.',
    currency: 'The row currency differs from the workspace currency.',
  },
  ar: {
    title: 'استيراد كتالوج CSV',
    file: 'اختر ملف CSV',
    help: 'حتى 100 منتج و24 كيلوبايت. استخدم أعمدة للرمز والاسم والسعر (مثل 12.99). عمود المخزون اختياري.',
    columns: 'مطابقة الأعمدة',
    sku: 'الرمز',
    name: 'الاسم',
    price: 'السعر',
    stock: 'المخزون',
    noStock: 'لا يوجد عمود للمخزون في الملف',
    managed: 'موقعك هو المسؤول عن هذا المنتج. غيّره من هناك.',
    select: 'اختر عمودًا',
    preview: 'معاينة',
    commit: 'استيراد المنتجات',
    pending: 'جارٍ التنفيذ…',
    invalidFile: 'اختر ملف CSV بترميز UTF-8 أصغر من 24 كيلوبايت.',
    stale: 'تغيّر الكتالوج. عاين الملف مجددًا قبل الاستيراد.',
    failed: 'تعذّر إكمال الاستيراد.',
    ready: 'معاينة تغييرات المنتجات',
    change: 'التغيير',
    add: 'إضافة',
    update: 'تحديث',
    unchanged: 'بلا تغيير',
    completed: 'عدد المنتجات المعدّلة',
    record: 'سجل CSV',
    malformed: 'صيغة CSV غير صالحة. تحقّق من علامات الاقتباس وتطابق الأعمدة.',
    headers: 'استخدم عناوين أعمدة غير مكررة وغير فارغة.',
    mapping: 'طابق كل حقل منتج بعمود مختلف.',
    empty: 'لا توجد منتجات في الملف.',
    limit: 'استخدم 100 صف منتجات أو أقل.',
    formula: 'أدخل نصًا عاديًا لا يبدأ بصيغة حسابية.',
    value: 'هذا الحقل غير صالح.',
    duplicate: 'رمز المنتج مكرر في هذا الملف.',
    currency: 'تختلف عملة الصف عن عملة مساحة العمل.',
  },
};

export default function CatalogueImport({
  workspace,
  locale,
  onImported,
}: {
  workspace: string;
  locale: 'en' | 'ar';
  onImported: () => void | Promise<void>;
}) {
  const t = copy[locale];
  const { money, count } = useFormats('UTC');
  const [csv, setCsv] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CatalogueMapping>(empty);
  const [preview, setPreview] = useState<CataloguePreview>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const complete = fields.every((field) => mapping[field]);
  const counts = preview?.status === 'ready' && !!preview.mapping.stock;

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setCsv('');
    setColumns([]);
    setMapping(empty);
    setPreview(undefined);
    setStatus('');
    if (!file) return;
    if (!file.size || file.size > 24_576) {
      setStatus(t.invalidFile);
      return;
    }
    setBusy(true);
    try {
      setCsv(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
    } catch {
      setStatus(t.invalidFile);
    } finally {
      setBusy(false);
    }
  }

  async function submit(action: 'preview' | 'commit') {
    setBusy(true);
    setStatus('');
    try {
      const revision = preview?.status === 'ready' ? preview.revision : undefined;
      const body = JSON.stringify({
        action,
        csv,
        mapping: complete ? mapping : undefined,
        revision: action === 'commit' ? revision : undefined,
      });
      if (new TextEncoder().encode(body).length > 32_768) {
        setStatus(t.invalidFile);
        return;
      }
      const response = await fetch('/api/catalogue/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-workspace': workspace },
        body,
      });
      if (response.status === 409) {
        setPreview(undefined);
        setStatus(t.stale);
        return;
      }
      if (!response.ok && response.status !== 422) {
        setStatus(response.status === 413 ? t.invalidFile : t.failed);
        return;
      }
      const result: CataloguePreview | { status: 'committed'; changed: number } = await response.json();
      if (result.status === 'committed') {
        setPreview(undefined);
        setStatus(`${t.completed} · ${new Intl.NumberFormat(locale).format(result.changed)}`);
        void Promise.resolve(onImported()).catch(() => {});
      } else {
        setColumns(result.columns);
        if (result.mapping) setMapping(result.mapping);
        setPreview(result);
      }
    } catch {
      setStatus(t.failed);
    } finally {
      setBusy(false);
    }
  }

  const issueMessage = (issue: CatalogueIssue) =>
    [
      issue.record && `${t.record} ${new Intl.NumberFormat(locale).format(issue.record)}`,
      issue.field && t[issue.field],
      t[issue.code],
    ]
      .filter(Boolean)
      .join(' · ');

  function formSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit('preview');
  }

  return (
    <details>
      <summary>{t.title}</summary>
      <form className="stack" onSubmit={formSubmit}>
        <label>
          {t.file}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => void readFile(event)}
          />
        </label>
        <p className="small muted">{t.help}</p>
        {columns.length > 0 && (
          <fieldset disabled={busy} className="stack">
            <legend>{t.columns}</legend>
            {([...fields, 'stock'] as const).map((field) => (
              <label key={field}>
                {t[field]}
                <select
                  value={mapping[field] ?? ''}
                  onChange={({ currentTarget }) => {
                    // Without a stock column the import leaves every count as it is.
                    const column = currentTarget.value || (field === 'stock' ? undefined : '');
                    setMapping({ ...mapping, [field]: column });
                    setPreview(undefined);
                  }}
                >
                  <option value="">{field === 'stock' ? t.noStock : t.select}</option>
                  {columns.map((column) => (
                    <option key={column} value={column}>
                      {column}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        <button className="quiet" disabled={busy || !csv || (columns.length > 0 && !complete)}>
          {t.preview}
        </button>
      </form>
      {preview?.status === 'invalid' && (
        <ul className="small" role="status">
          {preview.issues.map((issue, index) => (
            <li key={index}>{issueMessage(issue)}</li>
          ))}
        </ul>
      )}
      {preview?.status === 'ready' && (
        <>
          <div className="scroll-x" role="group" aria-label={t.ready} tabIndex={0}>
            <table>
              <caption>
                {t.ready} · <bdi>{preview.currency}</bdi>
              </caption>
              <thead>
                <tr>
                  {[t.sku, t.name, t.price, ...(counts ? [t.stock] : []), t.change].map((heading) => (
                    <th scope="col" key={heading}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.sku}>
                    <td>
                      <bdi>{row.sku}</bdi>
                    </td>
                    <td>
                      <bdi>{row.name}</bdi>
                    </td>
                    <td>
                      <bdi>{money(row.amount, preview.currency)}</bdi>
                    </td>
                    {counts && <td>{row.stock === undefined ? '' : count(row.stock)}</td>}
                    <td>{t[row.change]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="primary" disabled={busy} onClick={() => void submit('commit')}>
            {t.commit}
          </button>
        </>
      )}
      {(busy || status) && (
        <p className="small" role="status">
          {busy ? t.pending : status}
        </p>
      )}
    </details>
  );
}
