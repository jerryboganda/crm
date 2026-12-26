'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Guide, GuideRule, QualitySettings, Shares } from '../../src/quality';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { Rules } from './quality-rules';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/quality';
/** As many as the server takes. */
const most = 30;

function useChange() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function QualityPage() {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<QualitySettings>(path);
  const [writing, setWriting] = useState(false);
  const [now, ...older] = value?.versions ?? [];
  const published = ({ version, by, at }: Guide) =>
    fill(t.guideVersion, { version: count(version), by, time: date(at) });
  return (
    <Page
      title={t.guideTitle}
      note={t.guideHelp}
      actions={
        <Link href="/review" className="line-link">
          {active.role === 'agent' ? t.reviewMineTitle : t.reviewTitle}
        </Link>
      }
    >
      {error && (
        <div role="alert" className="row">
          <p>{t.guideLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <section className="section" aria-labelledby="guide-now">
            <h2 id="guide-now">{t.guideNow}</h2>
            {writing ? (
              <Write key={now?.id} from={now} onDone={() => setWriting(false)} />
            ) : (
              <>
                {now ? (
                  <>
                    <p className="small muted">{published(now)}</p>
                    <Rules rules={now.rules} />
                  </>
                ) : (
                  <p className="muted">{value.mayEdit ? t.guideNone : t.guideNoneYet}</p>
                )}
                {value.mayEdit && (
                  <div>
                    <button className={now ? 'quiet' : 'primary'} onClick={() => setWriting(true)}>
                      {now ? t.guideChange : t.guideWrite}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
          <Drawn key={JSON.stringify(value.shares)} settings={value} />
          {older.length > 0 && (
            <section className="section" aria-labelledby="guide-older">
              <h2 id="guide-older">{t.guideOlder}</h2>
              <p className="muted">{t.guideOlderHelp}</p>
              {older.map((guide) => (
                <details key={guide.id}>
                  <summary>{published(guide)}</summary>
                  <Rules rules={guide.rules} />
                </details>
              ))}
            </section>
          )}
        </>
      )}
    </Page>
  );
}

type Draft = Omit<GuideRule, 'id'> & { id?: string; key: string };
const blank = (): Draft => ({ key: crypto.randomUUID(), title: '', body: '' });

/** Rules keep their id while they are reworded, so an old decision still names the same rule. */
function Write({ from, onDone }: { from?: Guide; onDone: () => void }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useChange();
  const [rules, setRules] = useState<Draft[]>(
    () => from?.rules.map((rule) => ({ ...rule, key: rule.id })) ?? [blank()],
  );
  const [added, setAdded] = useState<string>();
  const set = (key: string, part: Partial<Draft>) =>
    setRules((all) => all.map((rule) => (rule.key === key ? { ...rule, ...part } : rule)));
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async () => {
          await change({
            action: 'publish',
            seen: from?.version ?? 0,
            rules: rules.map(({ id, title, body }) => ({ id, title, body })),
          });
          onDone();
        })
      }
    >
      <p className="muted">{t.guideWriteHelp}</p>
      {rules.map(({ key, title, body }, index) => {
        const name = fill(t.guideRuleNumber, { number: count(index + 1) });
        return (
          <fieldset key={key} className="stack tight guide-rule">
            <legend>{name}</legend>
            <label>
              {t.guideRuleTitle}
              <input
                dir="auto"
                required
                maxLength={120}
                value={title}
                autoFocus={key === added}
                onChange={(event) => set(key, { title: event.target.value })}
              />
            </label>
            <label>
              {t.guideRuleBody}
              <textarea
                dir="auto"
                rows={3}
                required
                maxLength={1000}
                value={body}
                onChange={(event) => set(key, { body: event.target.value })}
              />
            </label>
            {rules.length > 1 && (
              <div>
                <button
                  type="button"
                  className="quiet"
                  aria-label={`${t.guideRemove}: ${title || name}`}
                  onClick={() => setRules((all) => all.filter((rule) => rule.key !== key))}
                >
                  {t.guideRemove}
                </button>
              </div>
            )}
          </fieldset>
        );
      })}
      {rules.length < most && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              const next = blank();
              setAdded(next.key);
              setRules((all) => [...all, next]);
            }}
          >
            {t.guideAdd}
          </button>
        </div>
      )}
      <p className="hint">{t.guidePublishHelp}</p>
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.guidePublish}
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

const fieldsOf = [
  ['staffShare', 'shareStaff', 'shareStaffHelp'],
  ['agentShare', 'shareAgent', 'shareAgentHelp'],
  ['checkShare', 'shareCheck', 'shareCheckHelp'],
] as const;

function Drawn({ settings: { shares, checks, paused, mayEdit } }: { settings: QualitySettings }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const change = useChange();
  return (
    <section className="section" aria-labelledby="guide-shares">
      <h2 id="guide-shares">{t.sharesTitle}</h2>
      <p className="muted">{t.sharesHelp}</p>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (fields) =>
            change({
              action: 'shares',
              ...Object.fromEntries(fieldsOf.map(([name]) => [name, Number(fields.get(name))])),
            }),
          )
        }
      >
        <fieldset className="stack" disabled={!mayEdit}>
          {fieldsOf.map(([name, label, help]) => (
            <label key={name}>
              {t[label]}
              <input
                className="short"
                name={name}
                type="number"
                dir="ltr"
                inputMode="numeric"
                required
                min={0}
                max={100}
                step={1}
                aria-describedby={`${name}-help`}
                defaultValue={shares[name satisfies keyof Shares]}
              />
              <span className="hint" id={`${name}-help`}>
                {t[help]}
              </span>
            </label>
          ))}
          {(checks === 'off' || paused) && (
            <p className="notice warning">{checks === 'off' ? t.reviewOff : t.reviewStopped}</p>
          )}
          <p className="hint">{t.qualityLeftOut}</p>
          {mayEdit ? (
            <div>
              <button className="primary" disabled={busy}>
                {t.sharesSave}
              </button>
            </div>
          ) : (
            <p className="muted">{t.guideLead}</p>
          )}
        </fieldset>
      </form>
      {active.role !== 'agent' && (
        <Link className="line-link" href="/settings/ai">
          {t.aiTitle}
        </Link>
      )}
    </section>
  );
}
