'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import {
  type AgentWords,
  type Dialect,
  dialects,
  faultIn,
  greet,
  identify,
  voiceIn,
} from '../../src/ai/greeting';
import type { AgentProfile, ProfileScope, ProfileVersion, Trial } from '../../src/ai/profile';
import type { AgentTopics } from '../../src/ai/topics';
import type { Language } from '../../src/outreach-text';
import { ar, en } from '../language';
import { AgentMode, topicsPath, Topics } from './agent-topics';
import { useRecord } from './data';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { Bubble, WordingField } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { helps, Sources, SuggestedPicture } from './suggestion';
import { ThreadLoader } from './thread-line';
import { State } from './toolbar';

type Label = keyof typeof en;
const path = '/api/ai/profile';
const languages = ['en', 'ar'] as const;
const languageNames: Record<Language, Label> = { en: 'english', ar: 'arabic' };
const dialectNames: Record<Dialect, Label> = {
  standard: 'aiStandard',
  egyptian: 'aiEgyptian',
  gulf: 'dialectGulf',
  levantine: 'dialectLevantine',
  maghrebi: 'dialectMaghrebi',
};

const blank: AgentWords = {
  ...{ nameEn: '', nameAr: '', roleEn: '', roleAr: '', brandEn: '', brandAr: '' },
  ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '', tone: '' },
  language: null,
  dialect: 'standard',
};
const wordsOf = (from: AgentWords) =>
  Object.fromEntries(Object.keys(blank).map((key) => [key, from[key as keyof AgentWords]])) as AgentWords;
const scopeIn = ({ scopes }: AgentProfile, channel: string | null): ProfileScope =>
  scopes.find((scope) => scope.channel === channel) ?? {
    channel,
    changedAt: null,
    draft: null,
    versions: [],
  };
const inUse = ({ versions }: ProfileScope) => versions.find(({ current }) => current);
/** What the form starts from: the draft, then what customers meet, then what the business says for a new number. */
function begin(profile: AgentProfile, channel: string | null): AgentWords {
  const own = scopeIn(profile, channel);
  const shared = scopeIn(profile, null);
  const from = own.draft ?? inUse(own) ?? shared.draft ?? inUse(shared);
  return from ? wordsOf(from) : { ...blank, ...profile.start };
}

export function AgentSettings() {
  const t = useText();
  const profile = useRecord<AgentProfile>(path);
  const topics = useRecord<AgentTopics>(topicsPath);
  const [channel, setChannel] = useState<string | null>(null);
  const failed = profile.error || topics.error;
  const loaded = profile.value && topics.value;
  return (
    <Page title={t.agentTitle} note={t.agentHelp}>
      {failed && (
        <LoadFault
          label={t.agentLoadError}
          onRetry={() => {
            profile.retry();
            topics.retry();
          }}
        />
      )}
      {!loaded && !failed && <ThreadLoader label={t.loading} />}
      {profile.value && topics.value && (
        <>
          <AgentMode value={topics.value} published={profile.value.scopes.some((scope) => !!inUse(scope))} />
          <Who
            key={channel}
            tested={topics.value.topics.some((topic) => topic.tested)}
            profile={profile.value}
            channel={channel}
            onChannel={setChannel}
          />
          <Topics value={topics.value} />
        </>
      )}
    </Page>
  );
}

function Who({
  tested,
  profile,
  channel,
  onChannel,
}: {
  /** Topics passed their test with the profile as it is, and another one ends that. */
  tested: boolean;
  profile: AgentProfile;
  channel: string | null;
  onChannel: (channel: string | null) => void;
}) {
  const t = useText();
  const { active, busy, run, post, cache, refresh, notify, ask } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { mayEdit, numbers } = profile;
  const scope = scopeIn(profile, channel);
  const current = inUse(scope);
  const [words, setWords] = useState(() => begin(profile, channel));
  const [seen, setSeen] = useState(scope.changedAt);
  /** A number speaks for itself once it has something of its own, or once its owner starts to write it. */
  const [started, setStarted] = useState(false);
  const own = channel === null || !!scope.draft || !!current || started;
  const moved = scope.changedAt !== seen && !busy;
  const change = (part: Partial<AgentWords>) => setWords((before) => ({ ...before, ...part }));

  /** Sends one change. `take` replaces the words in the form with what is on the server afterwards. */
  async function send(action: object, said: 'saved' | 'agentPublished' = 'saved', take = false) {
    const next: AgentProfile = await post(path, { channel, ...action });
    cache.set(path, next);
    setSeen(scopeIn(next, channel).changedAt);
    if (take) setWords(begin(next, channel));
    await refresh();
    notify(said);
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { value } = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    const publishes = value === 'publish';
    void (async () => {
      const agreed =
        !publishes ||
        !tested ||
        (await ask({
          ...{ title: t.agentPublishTested, detail: t.agentPublishTestedHelp, confirm: t.agentPublish },
        }));
      if (agreed)
        await run(() =>
          send(
            { action: publishes ? 'publish' : 'save', seen, words },
            publishes ? 'agentPublished' : 'saved',
          ),
        );
    })();
  }
  async function settle(title: string, detail: string, confirm: string, action: object) {
    if (await ask({ title, detail, confirm })) await run(() => send(action, 'saved', true));
  }

  const writes = own && (mayEdit || !!current || !!scope.draft);
  return (
    <>
      <section className="panel chat-panel split-frame" aria-labelledby="agent-who">
        <div className="kind-name">
          <span className="sign" aria-hidden="true">
            <Icon name="user" />
          </span>
          <h2 id="agent-who">{t.agentWho}</h2>
        </div>
        <p className="muted">{t.agentWhoHelp}</p>
        {!mayEdit && <p className="muted">{t.agentOwnerOnly}</p>}
        {numbers.length > 0 && (
          <label className="agent-scope">
            {t.agentScope}
            <select value={channel ?? ''} onChange={(event) => onChannel(event.target.value || null)}>
              <option value="">{t.agentWhole}</option>
              {numbers.map(({ id, name }) => (
                <option key={id} value={id}>
                  {fill(inUse(scopeIn(profile, id)) ? t.agentNumberOwn : t.agentNumberShared, { name })}
                </option>
              ))}
            </select>
          </label>
        )}
        <div role="status" className="stack tight">
          {current ? (
            <State tone="good">
              {fill(t.agentInUse, {
                version: count(current.version),
                by: current.publishedBy,
                time: date(current.publishedAt),
              })}
            </State>
          ) : (
            <State>{channel ? t.agentShares : t.agentNothing}</State>
          )}
          {scope.draft && !moved && (
            <State tone="wait" icon="draft">
              {fill(t.agentDraftBy, { by: scope.draft.savedBy, time: date(scope.draft.savedAt) })}
            </State>
          )}
        </div>
        {moved && (
          <div role="alert" className="row notice warning">
            <p>{t.agentElsewhere}</p>
            <button
              className="quiet"
              onClick={() => {
                setWords(begin(profile, channel));
                setSeen(scope.changedAt);
              }}
            >
              {t.agentTheirs}
            </button>
          </div>
        )}
        {!own && mayEdit && (
          <div>
            <button className="quiet" onClick={() => setStarted(true)}>
              {t.agentGiveOwn}
            </button>
          </div>
        )}
        {writes && (
          <div className="split">
            <form className="stack" onSubmit={save}>
              <fieldset className="stack agent-words" disabled={!mayEdit}>
                <Words words={words} onChange={change} />
              </fieldset>
              {mayEdit && (
                <div className="foot-bar">
                  <Save value="publish" disabled={moved}>
                    {t.agentPublish}
                  </Save>
                  <Save className="quiet" value="save" formNoValidate disabled={moved}>
                    {t.agentSaveDraft}
                  </Save>
                </div>
              )}
              {mayEdit && (scope.draft || (channel && current)) && (
                <div className="row">
                  {scope.draft && (
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        void settle(t.agentDiscard, t.agentDiscardHelp, t.agentDiscard, { action: 'discard' })
                      }
                    >
                      {t.agentDiscard}
                    </button>
                  )}
                  {channel && current && (
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        void settle(t.agentShareAgain, t.agentShareAgainHelp, t.agentShareAgain, {
                          action: 'remove',
                        }).then(() => setStarted(false))
                      }
                    >
                      {t.agentShareAgain}
                    </button>
                  )}
                </div>
              )}
            </form>
            <Preview words={words} />
          </div>
        )}
        {scope.versions.length > 0 && (
          <div className="folds">
            <details>
              <summary>{t.agentVersions}</summary>
              <ul className="lines">
                {scope.versions.map((version) => (
                  <Version
                    key={version.version}
                    version={version}
                    onRestore={
                      mayEdit && !version.current
                        ? () =>
                            void settle(
                              fill(t.agentRestoreTitle, { version: count(version.version) }),
                              t.agentRestoreHelp,
                              t.agentRestore,
                              { action: 'restore', version: version.version },
                            )
                        : undefined
                    }
                  />
                ))}
              </ul>
            </details>
          </div>
        )}
      </section>
      {mayEdit && own && <TryOut words={words} connected={profile.connected} />}
    </>
  );
}

const greetingChips = {
  customer: 'chipCustomer',
  name: 'chipName',
  role: 'chipRole',
  brand: 'fieldBusiness',
} as const;
const { customer: _, ...identityChips } = greetingChips;

function Words({ words, onChange }: { words: AgentWords; onChange: (part: Partial<AgentWords>) => void }) {
  const t = useText();
  const line = (key: 'name' | 'role' | 'brand', labels: Record<Language, Label>, most: number) =>
    languages.map((language) => {
      const field = `${key}${language === 'en' ? 'En' : 'Ar'}` as const;
      return (
        <label key={field}>
          {t[labels[language]]}
          <input
            required
            maxLength={most}
            lang={language}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            autoComplete="off"
            value={words[field]}
            onChange={(event) => onChange({ [field]: event.target.value })}
          />
        </label>
      );
    });
  return (
    <>
      <fieldset className="stack">
        <legend>{t.agentPartName}</legend>
        <div className="fields">{line('name', { en: 'stageNameEn', ar: 'stageNameAr' }, 60)}</div>
        <div className="stack tight">
          <div className="fields">{line('role', { en: 'agentRoleEn', ar: 'agentRoleAr' }, 80)}</div>
          <p className="hint">{t.agentRoleHelp}</p>
        </div>
        <div className="fields">{line('brand', { en: 'agentBrandEn', ar: 'agentBrandAr' }, 80)}</div>
      </fieldset>
      <fieldset className="stack">
        <legend>{t.agentPartWords}</legend>
        <div className="stack tight">
          <div className="fields">
            {languages.map((language) => (
              <WordingField
                key={language}
                label={language === 'en' ? t.agentGreetingEn : t.agentGreetingAr}
                language={language}
                fields={Object.keys(greetingChips)}
                names={greetingChips}
                required={false}
                most={400}
                value={language === 'en' ? words.greetingEn : words.greetingAr}
                onChange={(value) => onChange({ [language === 'en' ? 'greetingEn' : 'greetingAr']: value })}
              />
            ))}
          </div>
          <p className="hint">{t.agentGreetingHelp}</p>
        </div>
        <div className="stack tight">
          <div className="fields">
            {languages.map((language) => (
              <WordingField
                key={language}
                label={language === 'en' ? t.agentIdentityEn : t.agentIdentityAr}
                language={language}
                fields={Object.keys(identityChips)}
                names={identityChips}
                required={false}
                most={300}
                value={language === 'en' ? words.identityEn : words.identityAr}
                onChange={(value) => onChange({ [language === 'en' ? 'identityEn' : 'identityAr']: value })}
              />
            ))}
          </div>
          <p className="hint">{t.agentIdentityHelp}</p>
        </div>
      </fieldset>
      <fieldset className="stack">
        <legend>{t.agentPartManner}</legend>
        <div className="stack">
          <label>
            {t.agentLanguage}
            <select
              value={words.language ?? ''}
              onChange={(event) => onChange({ language: (event.target.value || null) as Language | null })}
            >
              <option value="">{t.agentLanguageBusiness}</option>
              {languages.map((language) => (
                <option key={language} value={language}>
                  {t[languageNames[language]]}
                </option>
              ))}
            </select>
            <span className="hint">{t.agentLanguageHelp}</span>
          </label>
          <label>
            {t.agentDialect}
            <select
              value={words.dialect}
              onChange={(event) => onChange({ dialect: event.target.value as Dialect })}
            >
              {dialects.map((dialect) => (
                <option key={dialect} value={dialect}>
                  {t[dialectNames[dialect]]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          {t.agentTone}
          <textarea
            rows={3}
            maxLength={500}
            dir="auto"
            value={words.tone}
            onChange={(event) => onChange({ tone: event.target.value })}
          />
          <span className="hint">{t.agentToneHelp}</span>
        </label>
      </fieldset>
    </>
  );
}

const own: Record<Language, typeof en> = { en, ar };
/** The app writes these two sentences itself, so they show at once and without asking any service. */
function Preview({ words }: { words: AgentWords }) {
  const t = useText();
  const fault = faultIn(words);
  return (
    <aside className="stack agent-preview" aria-live="polite">
      <h3>{t.agentPreview}</h3>
      {fault && <p className="notice warning">{t[fault.code]}</p>}
      <div className="stack">
        {languages.map((language) => {
          const named = { language: t[languageNames[language]] };
          const voice = voiceIn(words, language);
          if (![voice.name, voice.role, voice.brand].every((word) => word.trim()))
            return (
              <p className="hint" key={language}>
                {fill(t.agentPreviewWaits, named)}
              </p>
            );
          return (
            <div className="stack" key={language}>
              <Bubble
                label={fill(t.agentPreviewFirst, named)}
                language={language}
                text={greet(voice, own[language].sampleName)}
              />
              <Bubble label={fill(t.agentPreviewAsked, named)} language={language} text={identify(voice)} />
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function Version({ version, onRestore }: { version: ProfileVersion; onRestore?: () => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const name = fill(t.agentVersion, { version: count(version.version) });
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <span>
          <strong>{name}</strong>
          {version.current && <span className="small muted"> · {t.agentVersionNow}</span>}
        </span>
        <span className="small muted">
          {fill(t.agentVersionBy, { by: version.publishedBy, time: date(version.publishedAt) })}
          {version.restoredFrom && <> {fill(t.agentVersionFrom, { version: count(version.restoredFrom) })}</>}
        </span>
        <span className="reply-body" lang={locale}>
          {greet(voiceIn(version, locale), own[locale].sampleName)}
        </span>
        {version.tone && (
          <span className="small breaks">
            {t.agentTone}: <bdi>{version.tone}</bdi>
          </span>
        )}
      </span>
      {onRestore && (
        <button
          className="quiet"
          disabled={busy}
          aria-label={`${t.agentRestore}: ${name}`}
          onClick={onRestore}
        >
          <Icon name="undo" size={20} />
          {t.agentRestore}
        </button>
      )}
    </li>
  );
}

const samples = ['agentSampleA', 'agentSampleB', 'agentSampleC'] as const;

function TryOut({ words, connected }: { words: AgentWords; connected: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, run, post } = useWorkspace();
  const [language, setLanguage] = useState<Language>(locale);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Trial & { language: Language }>();
  const [asking, setAsking] = useState(false);
  return (
    <section className="panel chat-panel" aria-labelledby="agent-try">
      <div className="kind-name">
        <span className="sign" aria-hidden="true">
          <Icon name="chat" />
        </span>
        <h2 id="agent-try">{t.agentTry}</h2>
      </div>
      <p className="muted">{t.agentTryHelp}</p>
      {!connected ? (
        <div>
          <p>{t.agentTryNeedsService}</p>
          <Link className="line-link" href="/settings/ai">
            {t.modeToService}
          </Link>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            setAnswer(undefined);
            setAsking(true);
            void run(async () => {
              const trial: Trial = await post(path, { action: 'try', words, language, question });
              setAnswer({ ...trial, language });
            }).finally(() => setAsking(false));
          }}
        >
          <label className="is-short">
            {t.agentTryLanguage}
            <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
              {languages.map((one) => (
                <option key={one} value={one}>
                  {t[languageNames[one]]}
                </option>
              ))}
            </select>
          </label>
          <div className="stack tight">
            <label>
              {t.agentQuestion}
              <input
                required
                maxLength={500}
                dir="auto"
                autoComplete="off"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
            </label>
            <div className="row" role="group" aria-label={t.agentSamples}>
              <span className="small muted" aria-hidden="true">
                {t.agentSamples}
              </span>
              {samples.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="text put-in"
                  lang={language}
                  onClick={() => setQuestion(own[language][sample])}
                >
                  <bdi>{own[language][sample]}</bdi>
                </button>
              ))}
            </div>
          </div>
          <div>
            <button className="quiet" disabled={busy}>
              <Icon name="send" size={20} />
              {t.agentAsk}
            </button>
          </div>
        </form>
      )}
      <div role="status" className="stack">
        {asking && <ThreadLoader label={t.agentAsking} />}
        {answer?.help && <p className="notice warning">{t[helps[answer.help] ?? 'helpPolicy']}</p>}
        {answer?.reply && (
          <Bubble
            label={t.agentAnswer}
            language={answer.language}
            text={`${answer.greeting}\n\n${answer.reply}`}
          />
        )}
      </div>
      {answer?.image && <SuggestedPicture {...answer.image} />}
      {answer?.reply && <Sources sources={answer.sources} />}
    </section>
  );
}
