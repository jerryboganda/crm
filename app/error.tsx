'use client';

import { useEffect } from 'react';
import { useText } from './ui/preferences';

export default function PageError({ error }: { error: unknown; retry: () => void }) {
  const t = useText();
  useEffect(() => console.error(error), [error]);
  return (
    <main className="entry entry-single stack" role="alert">
      <h1>{t.crashed}</h1>
      <p>{t.crashedHelp}</p>
      <button className="primary" onClick={() => window.location.reload()}>
        {t.reload}
      </button>
    </main>
  );
}
