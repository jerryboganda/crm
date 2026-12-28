'use client';

import { useState, type ReactNode } from 'react';
import type { en } from '../language';
import { Fold } from './fold';
import { Icon } from './icons';
import { DetailsForm, ItemFacts, type Product, useItemFacts } from './item-details';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { ProductForm } from './product-form';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Spoken } from './spoken';
import { SearchBox } from './toolbar';

/** Who approved an item depends on where it comes from. */
const approvals = {
  staff: 'productVersionBy',
  site: 'productVersionSite',
  api: 'productVersionKey',
} as const satisfies Record<Product['version_source'], keyof typeof en>;

/** Fewer items than this are seen at once. */
const enough = 8;

/** What is for sale, and how many are left. `children` stands beside the search, `empty` in place of a list without items. */
export function StockList({ children, empty }: { children?: ReactNode; empty?: ReactNode }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [typed, setTyped] = useState('');
  const { products } = snapshot;
  const sought = typed.trim().toLocaleLowerCase();
  const found = products.filter(({ name, sku }) => `${name} ${sku}`.toLocaleLowerCase().includes(sought));
  const searches = products.length >= enough;
  const none = products.length === 0;
  // What stands beside the search keeps its place in both states, so an import still says what it did.
  return (
    <>
      {none && empty}
      {(searches || children) && (
        <div className="toolbar">
          {searches && (
            <SearchBox label={t.itemFind} placeholder={t.itemFind} value={typed} onChange={setTyped} />
          )}
          {children}
        </div>
      )}
      {!none && (
        <section className="panel stack tight" aria-label={t.catalogue}>
          {sought && (
            <p role="status" className="small muted">
              {found.length
                ? fill(t.itemsFound, { count: count(found.length), total: count(products.length) })
                : t.itemsNoMatch}
            </p>
          )}
          <ul className="lines">
            {found.map((item) => (
              <Item key={item.id} item={item} />
            ))}
          </ul>
        </section>
      )}
    </>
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
  const counted = item.stock !== null;
  const mayOpen = item.managed ? active.role === 'owner' : lead;
  const version = (
    <p className="item-version muted">
      {fill(item.approved_by ? t[approvals[item.version_source]] : t.productVersion, {
        version: count(item.version),
        by: item.approved_by ?? '',
        time: date(item.version_at),
      })}
    </p>
  );
  return (
    <li className="line line-wraps item-line">
      <span className="item-sign" aria-hidden="true">
        <Icon name="box" />
      </span>
      <div className="item-words">
        <span>
          <strong>
            <bdi>{item.name}</bdi>
          </strong>{' '}
          <bdi className="small muted">{item.sku}</bdi>
        </span>
        <span className="item-facts small">
          <span className={item.stock === 0 ? 'is-late' : counted ? undefined : 'muted'}>
            {counted ? fill(t.inStock, { count: count(item.stock!) }) : t.notCounted}
          </span>
          {item.managed && <span className="muted">{t.fromWebsite}</span>}
          {item.price_until && (
            <span className={over ? 'is-late' : 'muted'}>
              {fill(over ? t.priceOver : t.priceEnds, { time: date(item.price_until) })}
            </span>
          )}
        </span>
        <span className="item-facts small muted">
          <ItemFacts item={item} attributes={snapshot.attributes} />
          {links(item).map(({ url, name }) => (
            <a key={name} href={url} target="_blank" rel="noreferrer">
              {name}
            </a>
          ))}
        </span>
        {!mayOpen && version}
      </div>
      <strong className="item-price">
        <bdi>{money(item.amount, item.currency)}</bdi>
      </strong>
      {mayOpen && (
        <Fold
          icon="edit"
          label={<Spoken shown={t.change} full={fill(t.changeItem, { name: item.name })} />}
          onToggle={setOpen}
        >
          {open && (
            <div className="stack">
              {version}
              {item.managed ? (
                <DetailsForm item={item} />
              ) : (
                <div className="stack rows-apart">
                  <Count key={item.stock} item={item} />
                  {active.role === 'owner' && <ProductForm item={item} />}
                </div>
              )}
            </div>
          )}
        </Fold>
      )}
    </li>
  );
}

function Count({ item }: { item: Product }) {
  const t = useText();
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
        <Save className="quiet">{t.saveStock}</Save>
      </div>
    </form>
  );
}
