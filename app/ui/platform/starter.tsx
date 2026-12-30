'use client';

import { useState } from 'react';
import type { Content } from '../../../src/platform/management/templates';
import { templateParts } from '../../../src/platform/management/lists';
import { useRecord } from '../data';
import { Empty, Skeleton } from '../empty';
import { Page } from '../frame';
import { LoadFault } from '../load-fault';
import { fill, usePreferences, useText } from '../preferences';
import { Save } from '../save';
import { useWorkspace } from '../session';
import { State } from '../toolbar';
import { useDays, useWords } from './shared';

type Offer = { id: string; name: string; content: Content; offeredAt: string; reviewedAt: string | null };

/** Setup the service offers to copy in. The owner reads it, chooses, and nothing else changes. */
export function Starter() {
  const t = useText();
  const { value, error, retry } = useRecord<{ offers: Offer[] }>('/api/starter');
  return (
    <Page title={t.plStarter} note={t.plStarterHelp}>
      {error && <LoadFault label={t.opsLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={4} label={t.loading} />}
      {value && !value.offers.length && <Empty icon="copy" title={t.plStarterEmpty} />}
      {value?.offers.map((offer) => (
        <OfferPanel key={offer.id} offer={offer} onDone={retry} />
      ))}
    </Page>
  );
}

function OfferPanel({ offer, onDone }: { offer: Offer; onDone: () => void }) {
  const t = useText();
  const word = useWords();
  const { locale } = usePreferences();
  const { run, post, notify, busy } = useWorkspace();
  const { date } = useDays();
  const [added, setAdded] = useState<number>();
  const content = offer.content;
  const present = templateParts.filter((part) => content[part].length);
  const lines: Record<(typeof templateParts)[number], { title: string; body?: string }[]> = {
    stages: content.stages.map((one) => ({ title: one[locale] })),
    replies: content.replies.map((one) => ({ title: one.title, body: one.body })),
    answers: content.answers.map((one) => ({ title: one.title, body: one.body })),
    reminders: content.reminders.map((one) => ({
      title: one.name,
      body: one.steps.map((step) => step[locale]).join('\n'),
    })),
    views: content.views.map((one) => ({ title: one.name })),
  };
  const send = (action: object) =>
    run(async () => {
      const result = await post('/api/starter', action);
      if (result.added)
        setAdded(
          Object.values(result.added as Record<string, number>).reduce((sum, count) => sum + count, 0),
        );
      notify('saved');
      onDone();
    });
  return (
    <section className="panel stack" aria-labelledby={offer.id}>
      <div className="panel-head">
        <h2 id={offer.id}>
          <bdi>{offer.name}</bdi>
        </h2>
        {offer.reviewedAt && (
          <State tone="good">{fill(t.plStarterDone, { date: date(offer.reviewedAt) })}</State>
        )}
      </div>
      {added !== undefined && <p role="status">{fill(t.plStarterAdded, { count: String(added) })}</p>}
      {present.map((part) => (
        <details key={part}>
          <summary>
            {word(`plPart_${part}`)} · {fill(t.plCount, { count: String(content[part].length) })}
          </summary>
          <ul className="lines">
            {lines[part].map((line, at) => (
              <li className="line line-wraps" key={at}>
                <div className="stack tight line-field">
                  <strong dir="auto">{line.title}</strong>
                  {line.body && (
                    <span className="small muted starter-body" dir="auto">
                      {line.body}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {!offer.reviewedAt && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void send({ action: 'take', offer: offer.id, parts: fields.getAll('part').map(String) });
          }}
        >
          <p className="small">{t.plStarterReview}</p>
          <fieldset className="stack tight">
            <legend>{t.plParts}</legend>
            <div className="ticks">
              {present.map((part) => (
                <label className="toggle" key={part}>
                  <input type="checkbox" name="part" value={part} defaultChecked />
                  {word(`plPart_${part}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row">
            <Save>{t.plStarterTake}</Save>
            <button
              type="button"
              className="text"
              disabled={busy}
              onClick={() => void send({ action: 'dismiss', offer: offer.id })}
            >
              {t.plStarterDismiss}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
