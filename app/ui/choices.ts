'use client';

import { useSearchParams } from 'next/navigation';

/** The address holds every choice, so a view can be bookmarked or sent to a colleague. */
export function useChoices<const Name extends string>(known: readonly Name[]) {
  const params = useSearchParams();
  const chosen = Object.fromEntries(known.map((name) => [name, params.get(name) ?? ''])) as Record<
    Name,
    string
  >;
  const choose = (change: Partial<Record<Name, string>>) => {
    const next = new URLSearchParams();
    for (const [name, value] of Object.entries<string>({ ...chosen, ...change }))
      if (value) next.set(name, value);
    window.history.replaceState(null, '', next.size ? `?${next}` : window.location.pathname);
  };
  return { chosen, choose };
}
