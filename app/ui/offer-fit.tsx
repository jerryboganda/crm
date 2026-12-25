'use client';

import type { Offer, OfferList } from '../../src/offers';
import type { Reason } from '../../src/recommend';
import { useFieldWords } from './custom-fields';
import { CopyButton } from './copy-field';
import { ItemFacts, useItemFacts } from './item-details';
import { fill, usePreferences, useText } from './preferences';

type Fit = NonNullable<OfferList['fit']>;
export const fits = ['suits', 'unsure', 'ruledOut'] as const;

/** Whether anything here can rule an item out. Without that, every item would seem to suit. */
export const decides = ({ advice }: Fit) =>
  fits.some((group) =>
    advice[group].some(({ reasons }) => reasons.some(({ matters, field }) => matters && field)),
  );

const useNames = () => {
  const { locale } = usePreferences();
  return (names: string[]) => new Intl.ListFormat(locale).format(names);
};

/** What would make the advice better, above the items it is about. */
export function FitAdvice({ fit }: { fit: Fit }) {
  const t = useText();
  const list = useNames();
  const { name } = useFieldWords();
  const { ask, differences } = fit.advice;
  const called = (ids: string[], from: { id: string; en: string; ar: string }[]) =>
    list(ids.flatMap((id) => from.filter((one) => one.id === id).map(name)));
  return (
    <>
      {ask.length > 0 && <p>{fill(t.fitAsk, { names: called(ask, fit.fields) })}</p>}
      {differences.length > 0 && (
        <p className="small muted">{fill(t.fitDiffer, { names: called(differences, fit.attributes) })}</p>
      )}
    </>
  );
}

/** What the chosen item is like, and why it suits this customer or does not. */
export function OfferFit({ offer, fit }: { offer: Offer; fit?: Fit }) {
  const t = useText();
  const list = useNames();
  const { name, show } = useFieldWords();
  const { said, links } = useItemFacts(fit?.attributes ?? []);
  const day = { type: 'date' as const, options: [] };
  const reasons = fit
    ? fits.flatMap((group) =>
        fit.advice[group].filter(({ product }) => product === offer.product).flatMap((one) => one.reasons),
      )
    : [];
  const about = (reason: Reason) => {
    if (reason.about === 'validFor') return t.validFor;
    const attribute = fit!.attributes.find(({ id }) => id === reason.about);
    return attribute ? name(attribute) : '';
  };
  const why = (reason: Reason) => {
    const { item, customer, result } = reason;
    if (result === 'itemUnknown') return fill(t.whyItemUnknown, { name: about(reason) });
    if (result === 'customerUnknown') {
      const field = fit!.fields.find(({ id }) => id === reason.field);
      return fill(t.whyCustomerUnknown, { name: field ? name(field) : '' });
    }
    if (reason.about === 'validFor')
      return fill(t.whyEnds, { item: show(day, String(item)), customer: show(day, String(customer)) });
    const attribute = fit!.attributes.find(({ id }) => id === reason.about)!;
    const field = fit!.fields.find(({ id }) => id === reason.field)!;
    return fill(t.whyDiffers, {
      name: name(attribute),
      item: said(attribute, item!),
      customer: show(field, customer!),
    });
  };
  const told = reasons.filter(({ matters, about: what }) => matters && what !== 'blocked');
  const agreed = told.filter(({ result }) => result === 'fits');
  return (
    <>
      <ItemFacts item={offer} attributes={fit?.attributes ?? []} />
      {agreed.length > 0 && <p>{fill(t.whyAgrees, { names: list(agreed.map(about)) })}</p>}
      {told
        .filter(({ result }) => result !== 'fits')
        .map((reason) => (
          <p key={reason.about} className={reason.result === 'differs' ? 'is-late' : undefined}>
            {why(reason)}
          </p>
        ))}
      {links(offer).map(({ url, name: called }) => (
        <div className="row" key={called}>
          <a href={url} target="_blank" rel="noreferrer">
            {called}
          </a>
          <CopyButton value={url} name={called} look="quiet" />
        </div>
      ))}
    </>
  );
}
