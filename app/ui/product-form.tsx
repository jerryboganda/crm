'use client';

import { useId, useState } from 'react';
import { currencyDigits, minorUnits } from '../../src/money';
import { instantOf, localOf } from './clock';
import { Fold } from './fold';
import { DetailInputs, detailsFrom, type Product } from './item-details';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

/** Adds an item, or changes the one it is given. */
export function ProductForm({ item }: { item?: Product }) {
  const t = useText();
  const { active, snapshot, run, write, post, refresh } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const problem = useId();
  const [wrong, setWrong] = useState(false);
  const [counted, setCounted] = useState(false);
  const [added, setAdded] = useState(0);
  const digits = currencyDigits(active.currency);
  const until = (
    <label>
      {t.priceUntil}
      <input
        type="datetime-local"
        name="priceUntil"
        defaultValue={item?.price_until ? localOf(item.price_until, active.time_zone) : undefined}
      />
    </label>
  );
  const rest = (
    <>
      <label>
        {t.inclusionsField}
        <textarea
          name="inclusions"
          rows={3}
          maxLength={2000}
          dir="auto"
          defaultValue={item?.inclusions.join('\n')}
        />
      </label>
      <DetailInputs key={added} item={item} />
      <label className="toggle">
        <input type="checkbox" name="needsDispatch" defaultChecked={item?.needs_dispatch} />
        {t.needsDispatch}
      </label>
    </>
  );
  return (
    <form
      className="stack"
      // A box that is refused must be seen, also when it lies in the closed part.
      onInvalidCapture={(event) => {
        const part = (event.target as HTMLElement).closest('details');
        if (part) part.open = true;
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const amount = minorUnits(String(fields.get('price')), digits);
        setWrong(!amount);
        if (!amount) return;
        const until = String(fields.get('priceUntil') ?? '');
        const inclusions = String(fields.get('inclusions') ?? '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        // A blank on the add form says nothing about an item already saved under that code, so it is left out.
        const given = <T,>(value: T, blank: boolean) => (item || !blank ? value : undefined);
        void run(async () => {
          const { id } = await write({
            action: 'product',
            sku: item?.sku ?? fields.get('sku'),
            name: fields.get('name'),
            amount,
            needsDispatch: given(fields.has('needsDispatch'), !fields.has('needsDispatch')),
            priceUntil: given(until ? instantOf(until, active.time_zone) : null, !until),
            inclusions: given(inclusions, !inclusions.length),
            ...detailsFrom(fields, snapshot.attributes, item),
          });
          if (counted) {
            const stock = Number(fields.get('stock'));
            await post('/api/sales', { action: 'count-stock', product: id, stock });
            await refresh();
          }
          if (item) return;
          setCounted(false);
          setAdded((count) => count + 1);
          form.reset();
          // Items are typed in one after another.
          form.querySelector('input')?.focus();
        });
      }}
    >
      {!item && <h2>{t.addProduct}</h2>}
      <div className="fields">
        <label>
          {t.name}
          <input required name="name" maxLength={140} defaultValue={item?.name} dir="auto" />
        </label>
        {!item && (
          <label>
            {t.sku}
            <input required name="sku" maxLength={140} />
          </label>
        )}
        <label>
          {fill(t.price, { currency: active.currency })}
          <input
            required
            name="price"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={item && (item.amount / 10 ** digits).toFixed(digits)}
            onChange={() => setWrong(false)}
            aria-invalid={wrong}
            aria-describedby={wrong ? problem : undefined}
          />
        </label>
        {item && until}
      </div>
      {wrong && (
        <p id={problem} className="notice warning" role="alert">
          {fill(t.priceInvalid, { digits: count(digits) })}
        </p>
      )}
      {!item && (
        <label className="toggle is-switch">
          <input type="checkbox" checked={counted} onChange={(event) => setCounted(event.target.checked)} />
          {t.countsStock}
        </label>
      )}
      {counted && (
        <label className="short unfolds">
          {t.stockLeft}
          <input type="number" name="stock" min={0} max={1_000_000} step={1} required />
        </label>
      )}
      {item ? (
        rest
      ) : (
        // A business that describes its items by its own attributes fills them in every time.
        <Fold look="text" icon="plus" label={t.moreAboutItem} open={snapshot.attributes.length > 0}>
          <div className="stack">
            <div className="fields">{until}</div>
            {rest}
          </div>
        </Fold>
      )}
      <div>
        <Save>{t.saveProduct}</Save>
      </div>
    </form>
  );
}
