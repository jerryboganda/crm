'use client';

import { useEffect } from 'react';
import { accentTokens } from '../../src/accent';
import { usePreferences, useText } from './preferences';

export type Business = { id: string; name: string; logo_id: string | null };

/** A client's own address carries that client's name. The shared address keeps the look of the service until that client has a logo. */
export function Wordmark({ business, named = false }: { business?: Business | null; named?: boolean }) {
  const t = useText();
  const { look } = usePreferences();
  if (business?.logo_id)
    return (
      <span className="wordmark has-logo">
        <img src={`/api/logos/${business.id}/${business.logo_id}`} alt={business.name} height={32} />
      </span>
    );
  if (look.logo && !(named && business))
    return (
      <span className="wordmark has-logo">
        <img src={`/api/look/${look.logo}`} alt={t.brand} height={32} />
      </span>
    );
  return (
    <span className="wordmark" dir="auto">
      {named && business ? business.name : t.brand}
    </span>
  );
}

export function useAccent(accent: string | null) {
  useEffect(() => {
    if (!accent) return;
    const { style } = document.documentElement;
    const { tokens } = accentTokens(accent);
    const before = Object.keys(tokens).map((name) => [name, style.getPropertyValue(name)]);
    for (const [name, value] of Object.entries(tokens)) style.setProperty(name, value);
    return () => {
      for (const [name, value] of before) style.setProperty(name, value);
    };
  }, [accent]);
}
