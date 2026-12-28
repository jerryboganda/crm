'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Guide, GuideRule, QualitySettings, Shares } from '../../src/quality';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, useText } from './preferences';
import { Rules } from './quality-rules';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ShareBar, State } from './toolbar';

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
        <Link href="/review" className="button quiet">
          {active.role === 'agent' ? t.reviewMineTitle : t.reviewTitle}
        </Link>
      }
    >
      {error && <LoadFault label={t.guideLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          <section className="panel stack" aria-labelledby="guide-now">
            <div className="panel-head">
              <div>
                <h2 id="guide-now">{t.guideNow}</h2>
                {now && !writing && <p className="small muted">{published(now)}</p>}
              </div>
              {now && value.mayEdit && !writing && (
                <button className="quiet" onClick={() => setWriting(true)}>
                  <Icon name="edit" size={20} />
                  {t.guideChange}
                </button>
              )}
            </div>
            {writing ? (
              <Write key={now?.id} from={now} onDone={() => setWriting(false)} />
            ) : now ? (
              <Rules rules={now.rules} />
            ) : (
              <Empty
                icon="note"
                title={value.mayEdit ? t.guideNone : t.guideNoneYet}
                action={
                  value.mayEdit && (
                    <button className="primary" onClick={() => setWriting(true)}>
                      {t.guideWrite}
                    </button>
                  )
                }
              />
            )}
          </section>
          <Drawn key={JSON.stringify(value.shares)} settings={value} />
          {older.length > 0 && (
            <section className="section" aria-labelledby="guide-older">
              <div>
                <h2 id="guide-older">{t.guideOlder}</h2>
                <p className="small muted">{t.guideOlderHelp}</p>
              </div>
              <div className="earlier-guides">
                {older.map((guide) => (
                  <details key={guide.id}>
                    <summary>{published(guide)}</summary>
                    <Rules rules={guide.rules} />
                  </details>
                ))}
              </div>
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
            <legend className="sr-only">{name}</legend>
            <strong className="guide-rule-name" aria-hidden="true">
              {name}
            </strong>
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
                  className="text"
                  aria-label={`${t.guideRemove}: ${title || name}`}
                  onClick={() => setRules((all) => all.filter((rule) => rule.key !== key))}
                >
                  <Icon name="trash" size={20} />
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
            <Icon name="plus" size={20} />
            {t.guideAdd}
          </button>
        </div>
      )}
      <p className="hint">{t.guidePublishHelp}</p>
      <div className="row">
        <Save>{t.guidePublish}</Save>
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
  const { active, submit } = useWorkspace();
  const change = useChange();
  const [typed, setTyped] = useState(shares);
  const stands = checks === 'off' ? t.checksOff : paused ? t.reviewStopped : '';
  return (
    <form
      className="panel stack"
      aria-labelledby="guide-shares"
      onSubmit={(event) =>
        submit(event, (fields) =>
          change({
            action: 'shares',
            ...Object.fromEntries(fieldsOf.map(([name]) => [name, Number(fields.get(name))])),
          }),
        )
      }
    >
      <div>
        <h2 id="guide-shares">{t.sharesTitle}</h2>
        <p className="small muted">{t.sharesHelp}</p>
      </div>
      <fieldset className="stack rows-apart" disabled={!mayEdit}>
        {fieldsOf.map(([name, label, help]) => (
          <div className="number-line" key={name}>
            <div className="stack tight">
              <label htmlFor={name}>{t[label]}</label>
              {/* The bar stays empty while nothing is checked, whatever share was chosen. */}
              <ShareBar share={name === 'checkShare' && stands ? 0 : typed[name] / 100} />
              {name === 'checkShare' && stands && (
                <div className="row">
                  <State tone={checks === 'off' ? 'off' : 'wait'}>{stands}</State>
                  {active.role !== 'agent' && (
                    <Link className="line-link" href="/settings/ai">
                      {t.aiTitle}
                    </Link>
                  )}
                </div>
              )}
              <span className="hint" id={`${name}-help`}>
                {t[help]}
              </span>
            </div>
            <input
              id={name}
              name={name}
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={100}
              step={1}
              aria-describedby={`${name}-help`}
              defaultValue={shares[name satisfies keyof Shares]}
              onChange={(event) => setTyped({ ...typed, [name]: Number(event.target.value) || 0 })}
            />
          </div>
        ))}
      </fieldset>
      <p className="hint">{t.qualityLeftOut}</p>
      {mayEdit ? (
        <div>
          <Save className="quiet">{t.sharesSave}</Save>
        </div>
      ) : (
        <p className="muted">{t.guideLead}</p>
      )}
    </form>
  );
}
