'use client';

import { useMemo } from 'react';
import { usePreferences } from './preferences';

const known = Intl.supportedValuesOf('currency');

/** Every currency by its code and its name. A browser and a server may name one a little differently. */
export function CurrencyOptions({ codes = known }: { codes?: string[] }) {
  const { locale } = usePreferences();
  const names = useMemo(() => new Intl.DisplayNames(locale, { type: 'currency' }), [locale]);
  return codes.map((code) => (
    <option key={code} value={code} suppressHydrationWarning>
      {code} · {names.of(code)}
    </option>
  ));
}
