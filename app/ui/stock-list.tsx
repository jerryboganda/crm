'use client';

import { useState } from 'react';
import type { en } from '../language';
import { DetailsForm, ItemFacts, type Product, useItemFacts } from './item-details';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { ProductForm } from './product-form';
import { useFormats, useWorkspace } from './session';

/** Who approved an item depends on where it comes from. */
const approvals = {
  staff: 'productVersionBy',
  site: 'productVersionSite',
  api: 'productVersionKey',
} as const satisfies Record<Product['version_source'], keyof typeof en>;

/** What is for sale, and how many are left. */
export function StockList() {
  const { snapshot } = useWorkspace();
  return (
    <ul className="lines">
      {snapshot.products.map((item) => (
        <Item key={item.id} item={item} />
      ))}
    </ul>
  );
}

function Item({ item }: { item: Product }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { links } = useItemFacts(snapshot.attributes);
  const { money, date, count } = useFormats(active.time_zone);
  const [open, setOpen] = useState(false);
  const over = item.price_until !== null && Date.parse(item.price_until) <= Date.now();
  const lead = ['owner', 'manager'].includes(active.role) && active.scope === 'all';
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <span>
          <bdi>{item.name}</bdi> <bdi className="small muted">{item.sku}</bdi>
        </span>
        <span className="small muted">
          {item.stock === null ? t.notCounted : fill(t.inStock, { count: count(item.stock) })}
          {item.managed && ` · ${t.fromWebsite}`}
        </span>
        <span className="small muted">
          {fill(item.approved_by ? t[approvals[item.version_source]] : t.productVersion, {
            version: count(item.version),
            by: item.approved_by ?? '',
            time: date(item.version_at),
          })}
        </span>
        {item.price_until && (
          <span className={`small ${over ? 'is-late' : 'muted'}`}>
            {fill(over ? t.priceOver : t.priceEnds, { time: date(item.price_until) })}
          </span>
        )}
        <span className="item-facts small muted">
          <ItemFacts item={item} attributes={snapshot.attributes} />
          {links(item).map(({ url, name }) => (
            <a key={name} href={url} target="_blank" rel="noreferrer">
              {name}
            </a>
          ))}
        </span>
      </span>
      <bdi>{money(item.amount, item.currency)}</bdi>
      {(item.managed ? active.role === 'owner' : lead) && (
        <details className="line-field" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary aria-label={fill(t.changeItem, { name: item.name })}>{t.change}</summary>
          {open && (
            <div className="stack">
              {item.managed ? (
                <DetailsForm item={item} />
              ) : (
                <>
                  <Count key={item.stock} item={item} />
                  {active.role === 'owner' && <ProductForm item={item} />}
                </>
              )}
            </div>
          )}
        </details>
      )}
    </li>
  );
}

function Count({ item }: { item: Product }) {
  const t = useText();
  const { busy } = useWorkspace();
  const sell = useSell();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const typed = String(new FormData(event.currentTarget).get('stock'));
        void sell(
          { action: 'count-stock', product: item.id, stock: typed ? Number(typed) : null },
          'stockSaved',
        );
      }}
    >
      <label className="short">
        {t.stockLeft}
        <input
          type="number"
          name="stock"
          min={0}
          max={1_000_000}
          step={1}
          defaultValue={item.stock ?? ''}
          aria-describedby={`stock-${item.id}`}
        />
      </label>
      <p id={`stock-${item.id}`} className="hint">
        {t.stockEmpty}
      </p>
      <div>
        <button className="quiet" disabled={busy}>
          {t.saveStock}
        </button>
      </div>
    </form>
  );
}
