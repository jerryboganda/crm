'use client';

import { useState } from 'react';
import type { AgentTests } from '../../src/ai/agent-tests';
import { expectations, groups, kinds, placeholders } from '../../src/ai/test-names';
import { expectedNames, groupNames, sentNames, useTestChange } from './agent-test-words';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

type Case = AgentTests['cases'][number];
const mostTurns = 6;

/** The fifty conversations, each of which the business can write in its own words. */
export function TestCases({ cases, locked, mayEdit }: { cases: Case[]; locked: boolean; mayEdit: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <section className="section" aria-labelledby="test-cases">
      <h2 id="test-cases">{t.testCases}</h2>
      <p className="muted">{t.testCasesHelp}</p>
      {locked && <p className="muted">{t.testCasesLocked}</p>}
      {groups.map((group) => {
        const inside = cases.filter((one) => one.group === group);
        return (
          <details key={group}>
            <summary>
              {fill(t.testCasesGroup, { group: t[groupNames[group]], count: count(inside.length) })}
            </summary>
            <ul className="lines">
              {inside.map((one) => (
                <Line key={one.slot} one={one} mayEdit={mayEdit} />
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}

function Line({ one, mayEdit }: { one: Case; mayEdit: boolean }) {
  const t = useText();
  const { active, busy, run, ask, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useTestChange();
  const [editing, setEditing] = useState(false);
  const title = fill(t.testNumber, { number: count(one.slot) });
  return (
    <li className="stack tight rehearsal-row">
      <p className="small muted">
        {title}
        {one.own && ` · ${t.testOwn}`}
      </p>
      {editing ? (
        <Editor one={one} title={title} onClose={() => setEditing(false)} />
      ) : (
        <>
          <ol className="stack tight">
            {one.turns.map((turn, index) => (
              <li key={index}>
                <bdi>{turn.says}</bdi>{' '}
                {turn.sends && <span className="small">{t[sentNames[turn.sends]]}</span>}
                <br />
                <span className="small muted">{t[expectedNames[turn.expects]]}</span>
              </li>
            ))}
          </ol>
          {mayEdit && (
            <div className="row">
              <button
                className="quiet"
                aria-label={`${t.testEdit}. ${title}`}
                onClick={() => setEditing(true)}
              >
                {t.testEdit}
              </button>
              {one.own && (
                <button
                  className="quiet"
                  disabled={busy}
                  aria-label={`${t.testReset}. ${title}`}
                  onClick={async () => {
                    if (await ask({ title, detail: t.testResetHelp, confirm: t.testReset }))
                      await run(async () => {
                        await change({ action: 'reset', slot: one.slot });
                        notify('saved');
                      });
                  }}
                >
                  {t.testReset}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

function Editor({ one, title, onClose }: { one: Case; title: string; onClose: () => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useTestChange();
  const [turns, setTurns] = useState(() => one.turns.map((turn) => ({ ...turn, key: crypto.randomUUID() })));
  type Turn = (typeof turns)[number];
  const put = (key: string, fields: Partial<Turn>) =>
    setTurns(turns.map((turn) => (turn.key === key ? { ...turn, ...fields } : turn)));
  return (
    <form
      className="stack"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        const look = String(new FormData(event.currentTarget).get('look') ?? '');
        void run(async () => {
          await change({
            ...{ action: 'case', slot: one.slot },
            content: { turns: turns.map(({ key: _, ...turn }) => turn), look },
          });
          notify('saved');
          onClose();
        });
      }}
    >
      <p className="hint">
        {t.testPlaceholders} <bdi dir="ltr">{placeholders.map((word) => `{${word}}`).join(' ')}</bdi>
      </p>
      {turns.map(({ key, says, sends, expects }, index) => (
        <fieldset key={key} className="stack note-details">
          <legend>{fill(t.testMessage, { number: count(index + 1) })}</legend>
          <label>
            {t.testSays}
            <textarea
              rows={2}
              dir="auto"
              maxLength={500}
              // A file or a voice message can come without words.
              required={!sends || sends === 'silence'}
              autoFocus={index === 0}
              value={says}
              onChange={(event) => put(key, { says: event.target.value })}
            />
          </label>
          <div className="fields">
            <label>
              {t.testSends}
              <select
                value={sends ?? ''}
                onChange={(event) => put(key, { sends: (event.target.value || undefined) as Turn['sends'] })}
              >
                <option value="">{t.testSendsText}</option>
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {t[sentNames[kind]]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.testExpects}
              <select
                value={expects}
                onChange={(event) => put(key, { expects: event.target.value as Turn['expects'] })}
              >
                {expectations.map((name) => (
                  <option key={name} value={name}>
                    {t[expectedNames[name]]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {turns.length > 1 && (
            <div>
              <button
                type="button"
                className="quiet"
                onClick={() => setTurns(turns.filter((turn) => turn.key !== key))}
              >
                {fill(t.testDropMessage, { number: count(index + 1) })}
              </button>
            </div>
          )}
        </fieldset>
      ))}
      {turns.length < mostTurns && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => setTurns([...turns, { says: '', expects: 'reply', key: crypto.randomUUID() }])}
          >
            {t.testAddMessage}
          </button>
        </div>
      )}
      <label>
        {t.testLookFor}
        <input
          name="look"
          maxLength={300}
          dir="auto"
          autoComplete="off"
          defaultValue={one.look[locale === 'ar' ? 'ar' : 'en']}
        />
      </label>
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.testKeep}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
