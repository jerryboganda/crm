'use client';

import { useState, type CSSProperties } from 'react';
import { ar, en } from '../../language';
import { initials } from '../frame';
import { Icon } from '../icons';
import { accentTokens } from '../../../src/accent';
import { usePreferences, useText } from '../preferences';

const sides = [
  { locale: 'en', dir: 'ltr', theme: 'light', t: en },
  { locale: 'ar', dir: 'rtl', theme: 'dark', t: ar },
] as const;

/** The same chat in both languages and both themes, one under the other. The visitor moves the line between them. */
export function Flip({ price }: { price: number }) {
  const t = useText();
  const { accent } = usePreferences().look;
  const own = accent ? (accentTokens(accent).tokens as CSSProperties) : undefined;
  const [at, setAt] = useState(52);
  return (
    <section className="flip" aria-labelledby="flip-title">
      <div className="landing-say">
        <h2 id="flip-title">{t.flipTitle}</h2>
        <p>{t.flipText}</p>
      </div>
      <div className="flip-view" dir="ltr" style={{ '--at': `${at}%` } as CSSProperties}>
        {sides.map(({ locale, dir, theme, t: words }) => (
          <div
            key={locale}
            className="flip-side"
            lang={locale}
            dir={dir}
            data-theme={theme}
            style={own}
            aria-hidden="true"
          >
            <div className="flip-head">
              <span className="avatar">{initials(words.saleCustomer)}</span>
              <span>
                <b>{words.saleCustomer}</b>
                <small>{words.landingWhatsapp}</small>
              </span>
            </div>
            <span className="is-incoming">{words.saleAsk}</span>
            <span className="is-outgoing">{words.saleAnswer}</span>
            <span className="is-outgoing flip-offer">
              <b>{words.saleItem}</b>
              <bdi>
                {new Intl.NumberFormat(locale, {
                  style: 'currency',
                  currency: 'EGP',
                }).format(price / 100)}
              </bdi>
            </span>
            <span className="flip-box">
              {words.flipWrite}
              <span>
                <Icon name="send" size={18} />
              </span>
            </span>
          </div>
        ))}
        <input
          type="range"
          min={0}
          max={100}
          value={at}
          aria-label={t.flipHandle}
          onChange={(event) => setAt(Number(event.target.value))}
        />
        <span className="flip-line" aria-hidden="true">
          <span>
            <Icon name="chevron" size={16} />
            <Icon name="chevron" size={16} />
          </span>
        </span>
      </div>
    </section>
  );
}
