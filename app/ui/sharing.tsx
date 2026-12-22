'use client';

import { useState } from 'react';
import { Page } from './frame';
import { useText } from './preferences';
import { useWorkspace } from './session';

type Language = 'en' | 'ar';

/** Which languages one person answers in. Saved as soon as a box changes. */
function LanguagesOf({ person, name, languages }: { person: string; name: string; languages: Language[] }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const options = [
    { code: 'en', label: t.english },
    { code: 'ar', label: t.arabic },
  ] as const;
  return (
    <div className="row language-choice" role="group" aria-label={name}>
      {options.map(({ code, label }) => (
        <label className="toggle" key={code}>
          <input
            type="checkbox"
            checked={languages.includes(code)}
            disabled={busy}
            onChange={(event) => {
              const next = event.target.checked
                ? [...languages, code]
                : languages.filter((language) => language !== code);
              void run(() => write({ action: 'languages', member: person, languages: next }));
            }}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

export function MyLanguages() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const me = snapshot.colleagues.find(({ user_id }) => user_id === snapshot.viewer);
  if (!me || snapshot.colleagues.length < 2) return null;
  return (
    <section className="section" aria-label={t.myLanguages}>
      <h2>{t.myLanguages}</h2>
      <p className="muted">{t.staffLanguagesHelp}</p>
      <LanguagesOf person={me.user_id} name={t.myLanguages} languages={me.languages} />
    </section>
  );
}

export function Sharing() {
  const t = useText();
  const { snapshot, busy, submit, write } = useWorkspace();
  const { routing, colleagues } = snapshot;
  const [answers, setAnswers] = useState(!!routing?.awayReply?.on);
  if (!routing) return null;
  const { autoAssign, awayReply } = routing;
  return (
    <Page title={t.routingSettings} note={t.routingHelp}>
      <form
        className="stack"
        key={JSON.stringify(routing)}
        onSubmit={(event) =>
          submit(event, (fields) =>
            write({
              action: 'routing',
              autoAssign: fields.has('autoAssign'),
              awayReply: {
                on: fields.has('on'),
                en: String(fields.get('en')).trim(),
                ar: String(fields.get('ar')).trim(),
              },
            }),
          )
        }
      >
        <div>
          <label className="toggle">
            <input type="checkbox" name="autoAssign" defaultChecked={autoAssign} />
            {t.autoAssign}
          </label>
          <p className="muted small">{t.autoAssignHelp}</p>
        </div>
        <fieldset className="stack">
          <legend>{t.awayReplyTitle}</legend>
          <div>
            <label className="toggle">
              <input
                type="checkbox"
                name="on"
                checked={answers}
                onChange={(event) => setAnswers(event.target.checked)}
              />
              {t.awayReplyOn}
            </label>
            <p className="muted small">{t.awayReplyHelp}</p>
          </div>
          <label>
            {t.awayReplyEnglish}
            <textarea
              name="en"
              dir="ltr"
              lang="en"
              rows={3}
              maxLength={1000}
              required={answers}
              defaultValue={awayReply?.en}
            />
          </label>
          <label>
            {t.awayReplyArabic}
            <textarea
              name="ar"
              dir="rtl"
              lang="ar"
              rows={3}
              maxLength={1000}
              required={answers}
              defaultValue={awayReply?.ar}
            />
          </label>
        </fieldset>
        <div>
          <button className="primary" disabled={busy}>
            {t.saveRouting}
          </button>
        </div>
      </form>
      <section className="section" aria-label={t.staffLanguages}>
        <h2>{t.staffLanguages}</h2>
        <p className="muted">{t.staffLanguagesHelp}</p>
        <ul className="lines">
          {colleagues.map((person) => (
            <li className="line line-wraps" key={person.user_id}>
              <strong dir="auto">{person.name}</strong>
              <LanguagesOf person={person.user_id} name={person.name} languages={person.languages} />
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
