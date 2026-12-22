'use client';

import { useState } from 'react';
import { currencyDigits, minorUnits } from '../../src/money';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

export function ProductForm() {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [wrong, setWrong] = useState(false);
  const digits = currencyDigits(active.currency);
  return (
    <form
      className="section"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const amount = minorUnits(String(fields.get('price')), digits);
        setWrong(!amount);
        if (!amount) return;
        void run(async () => {
          await write({ action: 'product', sku: fields.get('sku'), name: fields.get('name'), amount });
          form.reset();
        });
      }}
    >
      <h2>{t.addProduct}</h2>
      <div className="fields">
        <label>
          {t.name}
          <input required name="name" maxLength={140} />
        </label>
        <label>
          {t.sku}
          <input required name="sku" maxLength={140} />
        </label>
        <label>
          {fill(t.price, { currency: active.currency })}
          <input
            required
            name="price"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={wrong}
            aria-describedby={wrong ? 'price-error' : undefined}
          />
        </label>
      </div>
      {wrong && (
        <p id="price-error" className="notice warning" role="alert">
          {fill(t.priceInvalid, { digits: count(digits) })}
        </p>
      )}
      <div>
        <button disabled={busy} className="primary">
          {t.saveProduct}
        </button>
      </div>
    </form>
  );
}
