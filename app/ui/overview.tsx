'use client';

import Link from 'next/link';
import { Page } from './frame';
import { lossReasons } from './moves';
import { usePreferences, useText } from './preferences';
import Reporting from './reporting';
import { Sales } from './sales';
import { useFormats, useWorkspace } from './session';

export function Overview() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.overview}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return (
    <Page
      title={t.overview}
      note={active.name}
      actions={
        <Link href="/review" className="line-link">
          {t.reviewTitle}
        </Link>
      }
    >
      <Reporting workspace={active.id} locale={locale} />
      <Sales />
      {snapshot.losses.length > 0 && (
        <section className="section">
          <h2>{t.lossReasons}</h2>
          <ul className="lines">
            {snapshot.losses.map((row) => (
              <li className="line" key={row.reason}>
                <span>{lossReasons[row.reason] ? t[lossReasons[row.reason]] : row.reason}</span>
                <span>
                  {count(row.total)}
                  {row.recovered > 0 && ` · ${t.recovered} ${count(row.recovered)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
