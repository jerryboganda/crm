'use client';

import { useEffect, useRef, useState } from 'react';
import { currencyDigits, minorUnits } from '../../src/money';
import type { Offer, OfferList } from '../../src/offers';
import type { en } from '../language';
import type { Quote } from './composer';
import { load } from './data';
import { decides, FitAdvice, fits, OfferFit } from './offer-fit';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

const blocks: Record<string, keyof typeof en> = {
  priceExpired: 'blockedPrice',
  outOfStock: 'blockedStock',
  notEligible: 'blockedCustomer',
};

const groups = { suits: 'fitSuits', unsure: 'fitUnsure', ruledOut: 'fitOut' } as const;
/** The items under what is known about this customer, the best match first. One group when nothing decides. */
function grouped({ offers, fit }: OfferList): { label?: keyof typeof en; offers: Offer[] }[] {
  if (!fit || !decides(fit)) return [{ offers }];
  const open = offers.filter(({ blocked }) => !blocked);
  return [
    ...fits.map((group) => ({
      label: groups[group],
      offers: fit.advice[group].flatMap((one) => open.filter(({ product }) => product === one.product)),
    })),
    { label: 'fitBlocked' as const, offers: offers.filter(({ blocked }) => blocked) },
  ].filter((group) => group.offers.length);
}
/** What can be sold to this customer without a word against it, the best match first. */
const suitable = (list: OfferList) =>
  grouped(list)
    .filter(({ label }) => label !== groups.ruledOut)
    .flatMap(({ offers }) => offers.filter(({ blocked }) => !blocked));

/**
 * Prices are read when the form opens, for each account and when the customer's details change, so an old price is
 * never on offer.
 */
export function OfferForm({
  opportunity,
  conversation,
  known,
  onQuote,
}: {
  opportunity: string;
  conversation: string;
  /** What the customer's fields hold, as one text that changes with them. */
  known: string;
  onQuote: (quote: Quote) => void;
}) {
  const t = useText();
  const { active, busy, run, post, refresh, snapshot } = useWorkspace();
  const { money, date, count } = useFormats(active.time_zone);
  // Changes when a price or an item does, so an open form can read the new figures without being closed.
  const catalogue = snapshot.products.map(({ id, amount, currency }) => `${id}:${amount}${currency}`).join();
  const [account, setAccount] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<OfferList>();
  const [failure, setFailure] = useState<string>();
  const [lines, setLines] = useState([{ product: '', quantity: '1' }]);
  const [wrong, setWrong] = useState(false);
  const read = useRef<string>(undefined);
  const [changed, setChanged] = useState(0);
  const shown = useRef<OfferList>(undefined);
  shown.current = list;

  // The list on screen asks again only when the price list no longer matches it. Its own first read also writes the
  // price list, and seeing that arrive must not ask the website a second time.
  useEffect(() => {
    const held = shown.current;
    if (!held) return;
    const mine = snapshot.products.filter(({ managed }) => managed === (held.from === 'site'));
    const same =
      mine.length === held.offers.length &&
      held.offers.every((offer) =>
        mine.some(
          ({ id, amount, currency }) =>
            id === offer.product &&
            amount === (offer.general_amount ?? offer.amount) &&
            currency === offer.currency,
        ),
      );
    if (!same) setChanged((count) => count + 1);
  }, [catalogue]);

  useEffect(() => {
    const controller = new AbortController();
    setFailure(undefined);
    // A new detail of the same customer does not take away what is being typed.
    const asked = [conversation, account, attempt].join();
    if (read.current !== asked) setList(undefined);
    read.current = asked;
    load<OfferList>(
      `/api/offers?${new URLSearchParams({ conversation, ...(account && { account }) })}`,
      active.id,
      controller.signal,
    )
      .then((found) => {
        if (controller.signal.aborted) return;
        setList(found);
        setLines((held) =>
          held.map((line, index) =>
            found.offers.some(({ product, blocked }) => !blocked && product === line.product)
              ? line
              : { ...line, product: index ? '' : (suitable(found)[0]?.product ?? '') },
          ),
        );
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setFailure(error.message);
      });
    return () => controller.abort();
  }, [conversation, account, attempt, known, changed, active.id]);

  if (failure)
    return (
      <div role="alert" className="stack tight">
        <p>{t[(Object.hasOwn(t, failure) ? failure : 'unavailable') as keyof typeof en]}</p>
        <div>
          <button className="quiet" onClick={() => setAttempt((tries) => tries + 1)}>
            {t.retry}
          </button>
        </div>
      </div>
    );
  if (!list)
    return (
      <p className="muted" role="status">
        {t.pricesLoading}
      </p>
    );
  if (!list.offers.length) return <p className="muted">{t.noProducts}</p>;

  const chosen = lines.map(({ product }) => list.offers.find((offer) => offer.product === product));
  const blocked = list.offers.filter((offer) => offer.blocked);
  const ships = chosen.some((offer) => offer?.needs_dispatch);
  const currency = chosen[0]?.currency ?? active.currency;
  const digits = currencyDigits(currency);
  const change = (index: number, part: Partial<(typeof lines)[number]>) =>
    setLines(lines.map((line, at) => (at === index ? { ...line, ...part } : line)));

  const taken = (item: Offer, index: number) =>
    lines.some(({ product }, at) => at !== index && product === item.product);
  const choices = (offers: Offer[], index: number) =>
    offers.map((item) => (
      <option key={item.product} value={item.product} disabled={!!item.blocked || taken(item, index)}>
        {item.name} · {money(item.amount, item.currency)}
        {item.blocked && ` · ${t[blocks[item.blocked]]}`}
      </option>
    ));

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const charge = String(fields.get('delivery') ?? '').trim();
        const free = !charge || Number(charge) === 0;
        const delivery = free ? undefined : minorUnits(charge, digits);
        setWrong(!free && !delivery);
        if (!free && !delivery) return;
        void run(async () => {
          onQuote(
            await post('/api/workspace', {
              action: 'quote',
              opportunity,
              items: lines.map(({ product, quantity }) => ({ product, quantity: Number(quantity) })),
              account: list.account ?? undefined,
              delivery,
              deliverTo: String(fields.get('deliverTo') ?? '').trim() || undefined,
            }),
          );
          await refresh();
        });
      }}
    >
      {list.accounts.length > 0 && (
        <label>
          {t.customerAccount}
          <select value={list.account ?? ''} onChange={(event) => setAccount(event.target.value)} required>
            {!list.account && (
              <option value="" disabled>
                {t.pickAccount}
              </option>
            )}
            {list.accounts.map(({ id, hint }) => (
              <option key={id} value={id}>
                {hint ?? t.customerAccount}
              </option>
            ))}
          </select>
        </label>
      )}
      {list.fit && <FitAdvice fit={list.fit} />}
      {blocked.length < list.offers.length && !suitable(list).length && <p>{t.fitNone}</p>}
      {lines.map((line, index) => {
        const offer = chosen[index];
        return (
          <div className="offer-line" key={index}>
            <label>
              {lines.length > 1 ? fill(t.item, { number: count(index + 1) }) : t.product}
              <select
                value={line.product}
                onChange={(event) => change(index, { product: event.target.value })}
                required
              >
                {!line.product && (
                  <option value="" disabled>
                    {t.chooseItem}
                  </option>
                )}
                {grouped(list).map(({ label, offers }) =>
                  label ? (
                    <optgroup key={label} label={t[label]}>
                      {choices(offers, index)}
                    </optgroup>
                  ) : (
                    choices(offers, index)
                  ),
                )}
              </select>
            </label>
            <label>
              {t.quantity}
              <input
                type="number"
                min={1}
                max={Math.min(1000, offer?.stock ?? 1000)}
                value={line.quantity}
                onChange={(event) => change(index, { quantity: event.target.value })}
                required
              />
            </label>
            {offer && (
              <div className="offer-facts small muted">
                <OfferFit offer={offer} fit={list.fit} />
                {offer.stock !== null && <p>{fill(t.inStock, { count: count(offer.stock) })}</p>}
                {offer.regular_amount !== null && offer.regular_amount > offer.amount && (
                  <p>{fill(t.regularPrice, { price: money(offer.regular_amount, offer.currency) })}</p>
                )}
                {offer.general_amount != null && (
                  <p className="notice">
                    {fill(t.accountPrice, {
                      price: money(offer.amount, offer.currency),
                      general: money(offer.general_amount, offer.currency),
                    })}
                  </p>
                )}
                {offer.region && (
                  <p>
                    {t.region}: {offer.region}
                  </p>
                )}
                {offer.until && <p>{fill(t.priceEnds, { time: date(offer.until) })}</p>}
                {offer.inclusions.length > 0 && (
                  <p dir="auto">
                    {t.included}: {offer.inclusions.join(' · ')}
                  </p>
                )}
              </div>
            )}
            {index > 0 && (
              <button
                type="button"
                className="text"
                aria-label={fill(t.removeItem, { number: count(index + 1) })}
                onClick={() => setLines(lines.filter((_, at) => at !== index))}
              >
                {t.remove}
              </button>
            )}
          </div>
        );
      })}
      {lines.length < Math.min(20, list.offers.length - blocked.length) && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => setLines([...lines, { product: '', quantity: '1' }])}
          >
            {t.addItem}
          </button>
        </div>
      )}
      {ships && (
        <>
          {list.from === 'catalogue' && (
            <label>
              {fill(t.deliveryCharge, { currency })}
              <input
                name="delivery"
                inputMode="decimal"
                autoComplete="off"
                onChange={() => setWrong(false)}
                aria-invalid={wrong}
                aria-describedby={wrong ? `delivery-${opportunity}` : undefined}
              />
            </label>
          )}
          {wrong && (
            <p id={`delivery-${opportunity}`} className="notice warning" role="alert">
              {fill(t.amountInvalid, { digits: count(digits) })}
            </p>
          )}
          <label>
            {t.deliverTo}
            <textarea name="deliverTo" rows={2} maxLength={500} dir="auto" />
          </label>
        </>
      )}
      {list.from === 'site' && (
        <p className="small muted">
          {fill(t.pricesFromSite, { time: date(list.checked_at) })} {!list.account && t.noAccountPrices}
        </p>
      )}
      {blocked.length > 0 && (
        <details>
          <summary>{fill(t.notAvailableNow, { count: count(blocked.length) })}</summary>
          <ul className="lines small">
            {blocked.map((offer) => (
              <li key={offer.product} className="line">
                <span>{offer.name}</span>
                <span className="muted" dir="auto">
                  {offer.reason ?? t[blocks[offer.blocked!]]}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {t.quote}
        </button>
      </div>
    </form>
  );
}
