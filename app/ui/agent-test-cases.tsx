'use client';

import { useState } from 'react';
import type { AgentTests } from '../../src/ai/agent-tests';
import { expectations, groups, kinds, placeholders } from '../../src/ai/test-names';
import { expectedNames, groupNames, sentNames, useTestChange } from './agent-test-words';
import { Fold } from './fold';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

type Case = AgentTests['cases'][number];
const mostTurns = 6;

/** The fifty conversations, each of which the business can write in its own words. */
export function TestCases({ cases, locked, mayEdit }: { cases: Case[]; locked: boolean; mayEdit: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <section className="panel chat-panel" aria-labelledby="test-cases">
      <h2 id="test-cases">{t.testCases}</h2>
      <p className="muted">{t.testCasesHelp}</p>
      {locked && (
        <p className="cost-word">
          <Icon name="lock" size={20} />
          <span>{t.testCasesLocked}</span>
        </p>
      )}
      <div className="test-groups">
        {groups.map((group) => {
          const inside = cases.filter((one) => one.group === group);
          return (
            <Fold
              key={group}
              look="text"
              icon="chevron"

              label={
                <span>
                  {fill(t.testCasesGroup, { group: t[groupNames[group]], count: count(inside.length) })}
                </span>
              }
            >
              <ul className="lines">
                {inside.map((one) => (
                  <Line key={one.slot} one={one} mayEdit={mayEdit} />
                ))}
              </ul>
            </Fold>
          );
        })}
      </div>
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
      <div className="channel-line">
        <span className="small muted">{title}</span>
        {one.own && (
          <State tone="good" icon="edit">
            {t.testOwn}
          </State>
        )}
      </div>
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
                <Icon name="edit" size={20} />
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
                  <Icon name="undo" size={20} />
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
  const { active, run, notify } = useWorkspace();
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
        <fieldset key={key} className="stack rule-part">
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
                <Icon name="trash" size={20} />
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
            <Icon name="plus" size={20} />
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
        <Save>{t.testKeep}</Save>
        <button type="button" className="quiet" onClick={onClose}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
