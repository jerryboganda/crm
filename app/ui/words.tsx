'use client';

import { useState } from 'react';
import type { MessageFile } from '../../src/records';
import { useFault } from './fault';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';
import { useReadOnly } from './support';

/** Marks each phrase the first time it appears. Phrases that overlap an earlier mark are left as they are. */
export function Marked({ text, phrases }: { text: string; phrases: string[] }) {
  const spans: [from: number, to: number][] = [];
  for (const phrase of phrases) {
    const from = phrase ? text.indexOf(phrase) : -1;
    const to = from + phrase.length;
    if (from >= 0 && !spans.some(([start, end]) => from < end && to > start)) spans.push([from, to]);
  }
  spans.sort(([a], [b]) => a - b);
  return (
    <>
      {spans.map(([from, to], index) => (
        <span key={from}>
          {text.slice(spans[index - 1]?.[1] ?? 0, from)}
          <mark>{text.slice(from, to)}</mark>
        </span>
      ))}
      {text.slice(spans.at(-1)?.[1] ?? 0)}
    </>
  );
}

/** Someone who listened writes down, or puts right, what a recording says. */
export function WordsForm({ file, text, onSaved }: { file: string; text: string; onSaved?: () => void }) {
  const t = useText();
  const { busy, submit, post, refresh, notify } = useWorkspace();
  return (
    <form
      className="stack tight"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await post('/api/transcripts', { action: 'save-transcript', file, text: fields.get('words') });
          await refresh();
          notify('saved');
          onSaved?.();
        })
      }
    >
      <label>
        {t.wordsField}
        <textarea name="words" dir="auto" rows={3} required maxLength={10_000} defaultValue={text} />
      </label>
      <div>
        <button className="quiet" disabled={busy}>
          {t.wordsSave}
        </button>
      </div>
    </form>
  );
}

/** What a recording says, under the recording itself. */
export function Words({ file, helped }: { file: MessageFile; helped: boolean }) {
  const t = useText();
  const { busy, run, post, refresh } = useWorkspace();
  const readOnly = useReadOnly();
  const fault = useFault();
  const [asked, setAsked] = useState(false);
  const { transcript: words } = file;
  const waiting = !words?.text && (words ? !words.failure : asked);
  if (readOnly && !words) return null;
  return (
    <div className="words stack tight small">
      {words?.text ? (
        <>
          <p dir="auto">
            <Marked text={words.text} phrases={words.unclear.map(({ text }) => text)} />
          </p>
          {words.unclear.length > 0 && (
            <p>
              {t.wordsUnclear}{' '}
              {words.unclear.map(({ text }, index) => (
                <span key={index}>
                  {index > 0 && ' · '}
                  <strong>
                    <bdi>{text}</bdi>
                  </strong>
                </span>
              ))}
            </p>
          )}
          <p className="muted">
            {words.machine
              ? t.wordsMachine
              : words.confirmed_by && fill(t.wordsChecked, { by: words.confirmed_by })}
          </p>
        </>
      ) : (
        <p className={waiting ? 'muted' : undefined} role="status">
          {waiting
            ? t.wordsAsked
            : words?.failure
              ? `${t.wordsFailed} ${fault(words.failure)}`
              : t.wordsFailed}
        </p>
      )}
      {!readOnly && (
        <div className="row">
          {helped && !words?.text && !waiting && (
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await post('/api/transcripts', { action: 'transcribe', file: file.id });
                  setAsked(true);
                  await refresh();
                })
              }
            >
              {t.wordsAsk}
            </button>
          )}
          <details key={words?.text ?? ''}>
            <summary>{words?.text ? t.wordsCorrect : t.wordsType}</summary>
            <WordsForm file={file.id} text={words?.text ?? ''} />
          </details>
        </div>
      )}
    </div>
  );
}
