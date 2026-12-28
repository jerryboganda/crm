'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { CatalogueIssue, CatalogueMapping, CataloguePreview } from '../../src/catalogue-import';
import { useFieldWords } from './custom-fields';
import { Fold } from './fold';
import { Icon } from './icons';
import { useItemFacts } from './item-details';
import { NumberTable } from './number-table';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';

const fields = ['sku', 'name', 'price'] as const;
const optional = ['stock', 'valid_for', 'link_en', 'link_ar'] as const;
const empty: CatalogueMapping = { sku: '', name: '', price: '' };
const copy = {
  en: {
    title: 'Import catalogue CSV',
    file: 'Choose a CSV file',
    help: 'Up to 100 products and 24 KB. Use columns for SKU, name and price (for example, 12.99). Columns for stock, valid_for (such as 3 months), link_en, link_ar and your product attributes are optional. An empty cell there changes nothing.',
    columns: 'Match columns',
    sku: 'SKU',
    name: 'Name',
    price: 'Price',
    stock: 'Stock',
    valid_for: 'How long it lasts',
    link_en: 'Approved link in English',
    link_ar: 'Approved link in Arabic',
    details: 'Details',
    noStock: 'The file has no stock column',
    noColumn: 'Not in this file',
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
    help: 'حتى 100 منتج و24 كيلوبايت. استخدم أعمدة للرمز والاسم والسعر (مثل 12.99). أعمدة المخزون وvalid_for (مثل 3 أشهر) وlink_en وlink_ar وخصائص منتجاتك اختيارية. الخلية الفارغة فيها لا تغيّر شيئًا.',
    columns: 'مطابقة الأعمدة',
    sku: 'الرمز',
    name: 'الاسم',
    price: 'السعر',
    stock: 'المخزون',
    valid_for: 'المدة بعد الشراء',
    link_en: 'الرابط المعتمد بالإنجليزية',
    link_ar: 'الرابط المعتمد بالعربية',
    details: 'التفاصيل',
    noStock: 'لا يوجد عمود للمخزون في الملف',
    noColumn: 'غير موجود في هذا الملف',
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

type Ready = Extract<CataloguePreview, { status: 'ready' }>;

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
  const { attributes } = useWorkspace().snapshot;
  const { name } = useFieldWords();
  const { facts, links } = useItemFacts(attributes);
  const { importDrop } = useText();
  const [csv, setCsv] = useState('');
  const [file, setFile] = useState('');
  const [over, setOver] = useState(false);
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CatalogueMapping>(empty);
  const [preview, setPreview] = useState<CataloguePreview>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const complete = fields.every((field) => mapping[field]);
  const counts = preview?.status === 'ready' && !!preview.mapping.stock;
  const says =
    preview?.status === 'ready' && preview.rows.some(({ details }) => Object.keys(details).length > 0);
  const saidIn = ({ details }: Ready['rows'][number]) => {
    const item = {
      attributes: Object.fromEntries(
        Object.entries(details.attributes ?? {}).flatMap(([id, value]) =>
          value === null ? [] : [[id, value]],
        ),
      ),
      valid_for: details.validFor ?? null,
      link_en: details.links?.en ?? null,
      link_ar: details.links?.ar ?? null,
    };
    return [
      ...facts(item).map((fact) => `${fact.name}: ${fact.text}`),
      ...links(item).map((link) => `${link.name}: ${link.url}`),
    ];
  };

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setFile(file?.name ?? '');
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

  const map = (part: Partial<CatalogueMapping>) => {
    setMapping({ ...mapping, ...part });
    setPreview(undefined);
  };

  const issueMessage = (issue: CatalogueIssue) =>
    [
      issue.record && `${t.record} ${new Intl.NumberFormat(locale).format(issue.record)}`,
      issue.field && t[issue.field],
      issue.attribute && attributes.filter(({ id }) => id === issue.attribute).map(name)[0],
      t[issue.code],
    ]
      .filter(Boolean)
      .join(' · ');

  function formSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit('preview');
  }

  return (
    <Fold icon="upload" label={t.title} className="opens-panel">
      <form className="stack" onSubmit={formSubmit}>
        <label
          className={`drop ${over ? 'is-over' : ''}`}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
        >
          <Icon name={file ? 'file' : 'upload'} />
          <strong>{t.file}</strong>
          <span className="small muted">{file ? <bdi>{file}</bdi> : importDrop}</span>
          {/* It lies over the whole place, so the browser itself takes a file that is dropped there. */}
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
            <div className="fields">
              {[...fields, ...optional].map((field) => {
                const required = fields.some((one) => one === field);
                return (
                  <Column
                    key={field}
                    label={t[field]}
                    columns={columns}
                    none={required ? t.select : field === 'stock' ? t.noStock : t.noColumn}
                    chosen={mapping[field]}
                    // Without one of the optional columns the import leaves that part of every item as it is.
                    onChange={(column) => map({ [field]: column || (required ? '' : undefined) })}
                  />
                );
              })}
              {attributes.map((attribute) => (
                <Column
                  key={attribute.id}
                  label={name(attribute)}
                  columns={columns}
                  none={t.noColumn}
                  chosen={mapping.attributes?.[attribute.id]}
                  onChange={(column) => {
                    const { [attribute.id]: _, ...others } = mapping.attributes ?? {};
                    map({ attributes: column ? { ...others, [attribute.id]: column } : others });
                  }}
                />
              ))}
            </div>
          </fieldset>
        )}
        <div>
          <button className="quiet" disabled={busy || !csv || (columns.length > 0 && !complete)}>
            {t.preview}
          </button>
        </div>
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
          <NumberTable role="group" aria-label={t.ready}>
            <table>
              <caption>
                {t.ready} · <bdi>{preview.currency}</bdi>
              </caption>
              <thead>
                <tr>
                  {[
                    t.sku,
                    t.name,
                    t.price,
                    ...(counts ? [t.stock] : []),
                    ...(says ? [t.details] : []),
                    t.change,
                  ].map((heading) => (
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
                    {says && (
                      <td>
                        {saidIn(row).map((said) => (
                          <p key={said} className="small" dir="auto">
                            {said}
                          </p>
                        ))}
                      </td>
                    )}
                    <td>{t[row.change]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </NumberTable>
          <div>
            <button type="button" className="primary" disabled={busy} onClick={() => void submit('commit')}>
              {t.commit}
            </button>
          </div>
        </>
      )}
      {(busy || status) && (
        <p className="small" role="status">
          {busy ? t.pending : status}
        </p>
      )}
    </Fold>
  );
}

function Column({
  label,
  columns,
  none,
  chosen,
  onChange,
}: {
  label: string;
  columns: string[];
  none: string;
  chosen?: string;
  onChange: (column: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={chosen ?? ''} onChange={(event) => onChange(event.target.value)}>
        <option value="">{none}</option>
        {columns.map((column) => (
          <option key={column} value={column}>
            {column}
          </option>
        ))}
      </select>
    </label>
  );
}
