'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { FeatureId } from '../../src/ai/features';
import type { Operation } from '../../src/ai/gateway';
import type { AccountView, LinkedOverview, ProviderView } from '../../src/ai/linked/accounts';
import type { AiOverview, AiService } from '../../src/ai/settings';
import type { en } from '../language';
import { useRecord } from './data';
import { Skeleton } from './empty';
import { useFault } from './fault';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Meter, State } from './toolbar';

type Label = keyof typeof en;
type Purpose = AiService['purpose'];
type SignedIn = { signIn: string; models: string[] | null };
const path = '/api/ai';
const linkedPath = '/api/ai/linked';

type Effort = 'off' | 'low' | 'medium' | 'high' | 'max';
const effortLevels: Effort[] = ['off', 'low', 'medium', 'high', 'max'];
const effortWord: Record<Effort, Label> = {
  off: 'aiEffortOff',
  low: 'aiEffortLow',
  medium: 'aiEffortMedium',
  high: 'aiEffortHigh',
  max: 'aiEffortMax',
};
const providerNames: Record<string, string> = {
  opencode: 'OpenCode',
  'claude-code': 'Claude Code',
  codex: 'ChatGPT Codex',
  cline: 'Cline',
  kilo: 'Kilo Code',
};
const providerName = (id: string, provision: string) =>
  providerNames[id] ?? (id === 'provision' ? provision : id);
const keyNames: Record<string, string> = {
  opencode: 'OpenCode Console API key',
  'claude-code': 'Anthropic API key',
  codex: 'OpenAI API key',
  cline: 'Cline API key',
  kilo: 'Kilo Gateway personal access token',
};

const purposes: Record<Purpose, [name: Label, help: Label]> = {
  text: ['aiText', 'aiTextHelp'],
  speech: ['aiSpeech', 'aiSpeechHelp'],
  backup: ['aiBackup', 'aiBackupHelp'],
};
const uses: Record<Operation, Label> = {
  test: 'useTest',
  draft: 'useDraft',
  preview: 'usePreview',
  transcript: 'useTranscript',
  check: 'useCheck',
  calibration: 'useCalibration',
  agent: 'useAgent',
  'agent-test': 'useAgentTest',
};
const forWhom = 'crm:ai-purpose';

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object, said: Label = 'saved') => {
    cache.set(path, await post(path, action));
    await refresh();
    notify(said);
  };
}

export function AiHelp() {
  const t = useText();
  const { value, error, retry } = useRecord<AiOverview>(path);
  const linked = useRecord<LinkedOverview>(linkedPath);
  const back = useSignedIn();
  const locked = !!linked.value?.locked;
  return (
    <Page title={t.aiTitle} note={t.aiHelp}>
      {error && <LoadFault label={t.aiLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={2} label={t.loading} />}
      {value && <Standing overview={value} linked={linked.value} />}
      {linked.error && !linked.value && !error && <LoadFault label={t.aiLoadError} onRetry={linked.retry} />}
      {linked.value && !locked && (
        <FeatureRouting
          value={linked.value}
          provided={{
            text: !!value?.services.some((one) => one.purpose === 'text'),
            speech: !!value?.services.some((one) => one.purpose === 'speech'),
          }}
        />
      )}
      {linked.value && locked && <ManagedAi value={linked.value} />}
      {!linked.value && !linked.error && value && <Skeleton rows={6} label={t.loading} />}
      {/* Both answer one question, where the AI runs, so the link from the top leads here. */}
      {!locked && (
        <div id="ai-services" className="stack">
          {value && (
            <section className="panel stack" aria-label={t.aiYourProviders}>
              <div className="stack tight">
                <PanelHead icon="plug" title={t.aiYourProviders} />
                <p className="muted">{t.aiYourProvidersHelp}</p>
              </div>
              {(['text', 'speech', 'backup'] as const)
                .filter(
                  (purpose) => purpose !== 'backup' || value.services.some((one) => one.purpose === 'text'),
                )
                .map((purpose) => (
                  <ServiceFor
                    key={purpose}
                    purpose={purpose}
                    overview={value}
                    signedIn={back?.purpose === purpose ? back : undefined}
                  />
                ))}
            </section>
          )}
          {linked.value && <LinkedAccounts value={linked.value} />}
        </div>
      )}
      {value && !locked && value.services.length > 0 && (
        <div className="panel stack">
          {value.used && <Spending overview={value} used={value.used} />}
          <Limits overview={value} />
          <SpendingTable overview={value} />
        </div>
      )}
      {value && locked && (
        <div className="panel stack">
          {value.used && <Spending overview={value} used={value.used} />}
          <SpendingTable overview={value} />
        </div>
      )}
    </Page>
  );
}

/** While the operator's platform pool serves this business, the page shows what runs each feature and nothing to edit. */
function ManagedAi({ value }: { value: LinkedOverview }) {
  const t = useText();
  const fault = useFault();
  const rows = value.features;
  const stateOf = (row: LinkedOverview['features'][number]) => {
    if (!row.enabled) return t.flowOff;
    if (row.usable) return t.isConnected;
    return row.reason ? fault(row.reason) : t.aiNotSet;
  };
  return (
    <section className="panel stack" aria-label={t.aiManagedTitle}>
      <div className="stack tight">
        <PanelHead icon="lock" title={t.aiManagedTitle} />
        <p className="muted">{t.aiManagedNote}</p>
        <p className="small muted">{t.aiManagedLockNote}</p>
      </div>
      <div className="panel-part stack" role="group" aria-label={t.aiManagedFeatures}>
        <h3>{t.aiManagedFeatures}</h3>
        <NumberTable role="region" aria-label={t.aiManagedFeatures}>
          <table className="numbers">
            <thead>
              <tr>
                {[
                  t.aiManagedFeature,
                  t.aiManagedProvider,
                  t.aiManagedModel,
                  t.aiManagedReasoning,
                  t.aiFeatUse,
                ].map((heading, at) => (
                  <th scope="col" key={at === 4 ? 'use' : heading}>
                    {at === 4 ? t.aiState : heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const [nameKey] = featureLabels[row.feature];
                const effort =
                  row.effort === null ? t.aiReasoningDefault : t[effortWord[row.effort] as Label];
                return (
                  <tr key={row.feature}>
                    <th scope="row">{t[nameKey]}</th>
                    <td>{providerName(row.source, t.aiSourceProvision)}</td>
                    <td>
                      <bdi>{row.model ?? t.aiManagedNoRoute}</bdi>
                    </td>
                    <td>{row.model ? effort : ''}</td>
                    <td>{stateOf(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </NumberTable>
      </div>
    </section>
  );
}

/** Finishes a sign-in that began on this page and went through OpenRouter. */
function useSignedIn() {
  const params = useSearchParams();
  const router = useRouter();
  const place = usePathname();
  const { run, post } = useWorkspace();
  const [back, setBack] = useState<SignedIn & { purpose: Purpose }>();
  const used = useRef('');
  const state = params.get('state');
  const code = params.get('code');
  useEffect(() => {
    if (!state || !code || used.current === state) return;
    used.current = state;
    router.replace(place);
    void run(async () => {
      const given: SignedIn = await post(path, { action: 'signed-in', state, code });
      const purpose = sessionStorage.getItem(forWhom) === 'backup' ? 'backup' : 'text';
      sessionStorage.removeItem(forWhom);
      setBack({ ...given, purpose });
    });
  }, [state, code, place, router, run, post]);
  return back;
}

/** Features the owner switches on and off; the trial-style rows start enabled and do not make AI help "on". */
const gatedFeatures: FeatureId[] = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'transcribe_voice',
];

function Standing({
  overview: { settings, services, mayEdit },
  linked,
}: {
  overview: AiOverview;
  linked?: LinkedOverview;
}) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSend();
  const locked = !!linked?.locked;
  const anyService =
    services.length > 0 || (linked?.accounts ?? []).some((one) => one.status !== 'disconnected') || locked;
  const switched = linked?.features.filter((row) => row.enabled && gatedFeatures.includes(row.feature)) ?? [];
  const paused = locked
    ? (linked?.features ?? []).some((row) => row.enabled && row.reason === 'aiPaused')
    : settings.paused;
  const working = settings.drafts || settings.voice || settings.checks !== 'off' || switched.length > 0;
  const on = anyService && working && !paused;
  const [title, help] = locked
    ? paused
      ? [t.aiStopped, t.aiStoppedHelp]
      : [t.aiManagedTitle, t.aiManagedNote]
    : !anyService
      ? [t.aiNone, t.aiNoneHelp]
      : settings.paused
        ? [t.aiStopped, t.aiStoppedHelp]
        : working
          ? [t.aiRunning, null]
          : [t.aiIdle, t.aiIdleHelp];
  return (
    <section className="flow-state" data-on={on ? '' : undefined} aria-live="polite">
      <div>
        <h2>{title}</h2>
        {help && <p className="muted">{help}</p>}
      </div>
      {mayEdit && !anyService && (
        <a className="button quiet" href="#ai-services">
          {t.aiConnectFirst}
        </a>
      )}
      {mayEdit && !locked && anyService && (working || settings.paused) && (
        <button
          className={settings.paused ? 'primary' : 'quiet'}
          disabled={busy}
          onClick={() => void run(() => send({ action: 'pause', paused: !settings.paused }))}
        >
          <Icon name={settings.paused ? 'play' : 'pause'} size={20} />
          {settings.paused ? t.resume : t.pauseAll}
        </button>
      )}
    </section>
  );
}

function ServiceFor({
  purpose,
  overview,
  signedIn,
}: {
  purpose: Purpose;
  overview: AiOverview;
  signedIn?: SignedIn;
}) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const send = useSend();
  const fault = useFault();
  const [name, help] = purposes[purpose];
  const service = overview.services.find((one) => one.purpose === purpose);
  const provider = overview.providers.find(({ id }) => id === service?.provider);
  return (
    <section className="panel-part stack" aria-label={t[name]}>
      <div className="stack tight">
        <div className="pair-line">
          <h3>{t[name]}</h3>
          {service &&
            (service.last_failure ? (
              <State tone="bad">{t.needsYou}</State>
            ) : (
              <State tone="good">{t.isConnected}</State>
            ))}
        </div>
        <p className="muted">{t[help]}</p>
      </div>
      {service && provider ? (
        <div className="line line-wraps">
          <span>
            <strong>{provider.name}</strong> <bdi>{service.model}</bdi>
            <br />
            <span className="small muted">
              {fill(t.aiKeyEnds, { hint: service.key_hint })},{' '}
              {fill(t.aiSince, { time: date(service.connected_at) })}
            </span>
          </span>
          {overview.mayEdit && (
            <button
              className="danger"
              disabled={busy}
              aria-label={`${t.disconnect}: ${t[name]}`}
              onClick={() =>
                void ask({ title: t[name], detail: t.aiDisconnectConfirm, confirm: t.disconnect }).then(
                  (agreed) => {
                    if (agreed) void run(() => send({ action: 'disconnect', purpose }));
                  },
                )
              }
            >
              {t.disconnect}
            </button>
          )}
        </div>
      ) : (
        !overview.mayEdit && <p>{t.aiNotSet}</p>
      )}
      {service && provider && <TrainingNote provider={provider} />}
      {service?.last_failure && (
        <p className="notice warning">
          {fill(t.aiLastFailure, {
            time: date(service.last_failure.at),
            reason: fault(service.last_failure.code),
          })}
        </p>
      )}
      {overview.mayEdit && (
        <Fold
          key={signedIn?.signIn ?? service?.connected_at}
          icon={service ? 'edit' : 'plus'}
          open={!!signedIn || (purpose === 'text' && !service)}
          label={fill(service ? t.aiChangeNamed : t.aiConnectNamed, { name: t[name] })}
        >
          <ConnectForm purpose={purpose} overview={overview} signedIn={signedIn} />
        </Fold>
      )}
    </section>
  );
}

const trainings: Record<AiOverview['providers'][number]['training'], keyof typeof en> = {
  no: 'trainingNo',
  paid: 'trainingPaid',
  setting: 'trainingSetting',
  routed: 'trainingRouted',
  ask: 'trainingAsk',
};

/** What the provider's own terms say about training on customer chats, with the page that says it. */
function TrainingNote({ provider }: { provider: AiOverview['providers'][number] }) {
  const t = useText();
  const { id, name, training, terms } = provider;
  return (
    <p className="small">
      {fill(t[id === 'compatible' ? 'trainingOther' : trainings[training]], { provider: name })}{' '}
      {t.trainingOwn}
      {terms && (
        <>
          {' '}
          <a href={terms} target="_blank" rel="noreferrer">
            {fill(t.trainingTerms, { provider: name })}
          </a>
        </>
      )}
    </p>
  );
}

function ConnectForm({
  purpose,
  overview,
  signedIn,
}: {
  purpose: Purpose;
  overview: AiOverview;
  signedIn?: SignedIn;
}) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  const offered = overview.providers.filter(({ speech }) => purpose !== 'speech' || speech);
  const [provider, setProvider] = useState<AiService['provider']>(signedIn ? 'openrouter' : offered[0].id);
  const [endpoint, setEndpoint] = useState('');
  const [key, setKey] = useState('');
  /** Undefined until asked. Null when the provider has no list. */
  const [models, setModels] = useState<string[] | null | undefined>(signedIn?.models);
  const [model, setModel] = useState(signedIn?.models?.[0] ?? '');
  const about = offered.find(({ id }) => id === provider)!;
  const known = overview.services.some((one) => one.provider === provider);
  const signIn = provider === 'openrouter' ? signedIn?.signIn : undefined;
  const source = {
    purpose,
    provider,
    ...(about.address && { endpoint: endpoint.trim() }),
    ...(key.trim() ? { key: key.trim() } : signIn && { signIn }),
  };
  const restart = () => {
    setModels(undefined);
    setModel('');
  };
  return (
    <form
      className="stack"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const price = (name: string) => (fields.get(name) ? Number(fields.get(name)) : null);
        void run(async () => {
          if (models === undefined) {
            const found: { models: string[] | null } = await post(path, { action: 'models', ...source });
            const list = found.models?.length ? found.models : null;
            setModels(list);
            setModel(list?.[0] ?? '');
            return;
          }
          await send(
            {
              action: 'connect',
              ...source,
              model: model.trim(),
              inputPrice: price('inputPrice'),
              outputPrice: price('outputPrice'),
              minutePrice: price('minutePrice'),
              agreed: overview.settings.agreed || fields.has('agreed'),
            },
            'aiConnected',
          );
        });
      }}
    >
      {signIn && <p role="status">{t.aiOpenRouterBack}</p>}
      <label>
        {t.aiProvider}
        <select
          value={provider}
          onChange={(event) => {
            setProvider(event.target.value as AiService['provider']);
            restart();
          }}
        >
          {offered.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <span className="hint">{t.aiPlaces}</span>
      </label>
      <TrainingNote provider={about} />
      {provider === 'openrouter' && !signIn && (
        <div className="row">
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const { url } = await post(path, { action: 'sign-in' });
                sessionStorage.setItem(forWhom, purpose);
                window.location.assign(url);
              })
            }
          >
            {t.aiOpenRouterButton}
          </button>
          <span className="small muted">{t.aiOpenRouterHelp}</span>
        </div>
      )}
      {about.address && (
        <label>
          {t.aiAddressField}
          <input
            type="url"
            dir="ltr"
            required
            maxLength={500}
            placeholder="https://"
            value={endpoint}
            onChange={(event) => {
              setEndpoint(event.target.value);
              restart();
            }}
          />
          <span className="hint">{provider === 'nvidia' ? t.aiNvidiaHelp : t.aiAddressHelp}</span>
        </label>
      )}
      {!signIn && (
        <label>
          {t.aiKeyField}
          <input
            type="password"
            dir="ltr"
            autoComplete="new-password"
            required={!known}
            minLength={8}
            maxLength={2000}
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              restart();
            }}
          />
          <span className="hint">{known ? t.aiKeyKept : t.aiKeyHelp}</span>
        </label>
      )}
      {models !== undefined && (
        <m.div
          className="stack"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          <label>
            {t.aiModelField}
            {models ? (
              <select value={model} onChange={(event) => setModel(event.target.value)}>
                {models.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                dir="ltr"
                required
                maxLength={200}
                pattern="[\w.:\/@\-]+"
                value={model}
                onChange={(event) => setModel(event.target.value)}
              />
            )}
            <span className="hint" role="status">
              {models ? fill(t.aiModelFound, { count: count(models.length) }) : t.aiModelTyped}
            </span>
          </label>
          <details>
            <summary>{t.aiPrices}</summary>
            <div className="stack tight">
              <p className="hint">{t.aiPricesHelp}</p>
              <div className="fields">
                {(purpose === 'speech'
                  ? ([['minutePrice', 'aiMinutePrice']] as const)
                  : ([
                      ['inputPrice', 'aiInputPrice'],
                      ['outputPrice', 'aiOutputPrice'],
                    ] as const)
                ).map(([name, label]) => (
                  <label key={name}>
                    {t[label]}
                    <input name={name} type="number" min={0} max={100_000} step="0.0001" />
                  </label>
                ))}
              </div>
            </div>
          </details>
          {!overview.settings.agreed && (
            <label className="toggle">
              <input type="checkbox" name="agreed" required />
              {t.aiAgreement}
            </label>
          )}
        </m.div>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {models === undefined ? t.aiFindModels : t.aiConnectNow}
        </button>
      </div>
    </form>
  );
}

/** By whom they serve, so that an owner finds the one switch and does not read eight. */
const featureGroups: { name: Label; features: FeatureId[] }[] = [
  { name: 'aiGroupReplies', features: ['draft_reply', 'draft_comment', 'check_reply'] },
  { name: 'aiGroupAgent', features: ['agent_reply', 'profile_trial'] },
  { name: 'aiSpeech', features: ['transcribe_voice'] },
  { name: 'aiGroupTests', features: ['agent_test', 'calibration'] },
];
const featureLabels: Record<FeatureId, [name: Label, help: Label]> = {
  draft_reply: ['aiFeatDraftReply', 'aiFeatDraftReplyHelp'],
  draft_comment: ['aiFeatDraftComment', 'aiFeatDraftCommentHelp'],
  check_reply: ['aiCheckReply', 'aiCheckReplyHelp'],
  agent_reply: ['aiFeatAgentReply', 'aiFeatAgentReplyHelp'],
  agent_test: ['aiFeatAgentTest', 'aiFeatAgentTestHelp'],
  calibration: ['aiFeatCalibration', 'aiFeatCalibrationHelp'],
  profile_trial: ['aiFeatProfileTrial', 'aiFeatProfileTrialHelp'],
  transcribe_voice: ['aiFeatTranscribe', 'aiFeatTranscribeHelp'],
};
/** They ask whatever they test, so there is nothing to choose but whether they may run. */
const tests: FeatureId[] = ['agent_test', 'calibration'];
const tiers: Record<string, Label> = {
  go: 'aiTierGo',
  console: 'aiTierConsole',
  free: 'aiTierFree',
};
const meterNames = { rolling: 'aiMeterRolling', weekly: 'aiMeterWeekly', monthly: 'aiMeterMonthly' } as const;

function useSendLinked() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object, said?: Label) => {
    const fresh = await post(linkedPath, action);
    cache.set(linkedPath, fresh);
    await refresh();
    if (said) notify(said);
    return fresh;
  };
}

function Limits({ overview: { settings, mayEdit } }: { overview: AiOverview }) {
  const t = useText();
  const { submit } = useWorkspace();
  const send = useSend();
  return (
    <section className="panel-part stack tight" aria-label={t.aiLimits}>
      <h3>{t.aiLimits}</h3>
      <form
        key={`${settings.textCap}:${settings.speechMinutes}`}
        onSubmit={(event) =>
          submit(event, (fields) =>
            send({
              action: 'limits',
              textCap: Number(fields.get('textCap')),
              speechMinutes: Number(fields.get('speechMinutes')),
            }),
          )
        }
      >
        <fieldset className="stack" disabled={!mayEdit}>
          <div className="fields">
            <label>
              {t.aiTextCap}
              <input
                name="textCap"
                type="number"
                required
                min={10_000}
                max={1_000_000_000}
                defaultValue={settings.textCap}
              />
            </label>
            <label>
              {t.aiSpeechCap}
              <input
                name="speechMinutes"
                type="number"
                required
                min={1}
                max={160_000}
                defaultValue={settings.speechMinutes}
              />
            </label>
          </div>
          <p className="hint">{t.aiCapHelp}</p>
          {mayEdit && (
            <div>
              <Save className="quiet">{t.aiSaveLimits}</Save>
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}

function LinkedAccounts({ value }: { value: LinkedOverview }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const { usage, meters } = value;
  const spent = usage?.reduce((sum, row) => sum + row.cost, 0) ?? 0;
  const amount =
    spent > 0 && spent < 0.01
      ? fill(t.aiCostTiny, { amount: money(1, 'USD') })
      : money(Math.round(spent * 100), 'USD');
  const anyAccount = value.providers.some((provider) => provider.accounts.length > 0);
  return (
    <section className="panel stack" aria-label={t.aiLinkedTitle}>
      <div className="stack tight">
        <PanelHead icon="link" title={t.aiLinkedTitle} />
        <p className="muted">{t.aiProvidersNote}</p>
      </div>
      {!anyAccount && <p className="muted">{t.aiLinkedNone}</p>}
      {value.providers.map((provider) => (
        <ProviderCard
          key={provider.id}
          provider={provider}
          mayEdit={value.mayEdit}
          meters={provider.id === 'opencode' ? meters : null}
        />
      ))}
      {usage && <p className="small">{fill(t.aiLinkedSpend, { amount })}</p>}
    </section>
  );
}

/** One provider's card: its accounts, the ways to add another, and for OpenCode its Go meters. */
function ProviderCard({
  provider,
  mayEdit,
  meters,
}: {
  provider: ProviderView;
  mayEdit: boolean;
  meters: LinkedOverview['meters'];
}) {
  const t = useText();
  const { active, busy, run, fail, ask, post, cache, refresh, notify } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const send = useSendLinked();
  const [pending, setPending] = useState<{
    state: string;
    url: string;
    code: string;
    input: 'code' | 'none';
    expiresAt: number;
  }>();
  const [key, setKey] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const name = provider.name;
  const isOpenCode = provider.id === 'opencode';
  const activeAccounts = provider.accounts.filter((one) => one.status === 'active');
  const canSignIn = isOpenCode || provider.cliAvailable;

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer = 0;
    const check = async () => {
      try {
        const result = await post(linkedPath, { action: 'poll', state: pending.state });
        if (stopped) return;
        if (result.status === 'connected') {
          cache.set(linkedPath, result.overview);
          await refresh();
          notify('aiLinkConnected');
          setPending(undefined);
          return;
        }
        if (Date.now() > pending.expiresAt + 30_000) {
          setPending(undefined);
          notify('aiSignIn');
          return;
        }
        timer = window.setTimeout(check, result.slow ? 7000 : 2500);
      } catch (error) {
        if (stopped) return;
        setPending(undefined);
        if (error instanceof Refused && (error.message === 'aiSignIn' || error.message === 'aiKey'))
          fail(error);
        else timer = window.setTimeout(check, 5000);
      }
    };
    timer = window.setTimeout(check, 1500);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [pending, post, cache, refresh, notify, fail]);

  const signIn = () =>
    run(async () => {
      const started = await post(linkedPath, { action: 'start', provider: provider.id });
      setPending({
        state: started.state,
        url: started.url,
        code: started.code ?? '',
        input: started.input === 'code' ? 'code' : 'none',
        expiresAt: Date.now() + Number(started.expiresIn ?? 600) * 1000,
      });
    });

  const keyForm = (
    <form
      className="stack tight"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const field = key.trim();
        const form = event.currentTarget;
        if (!field) return;
        void run(async () => {
          await send({ action: 'key', provider: provider.id, key: field }, 'aiLinkConnected');
          setKey('');
          form.reset();
        });
      }}
    >
      <label>
        {isOpenCode ? t.aiLinkKey : t.aiKeyLabel}
        <input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={2000}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <span className="hint">{isOpenCode ? t.aiLinkKeyHelp : t.aiKeyHelp}</span>
      </label>
      <div>
        <button className="quiet" disabled={busy || !key.trim()}>
          {isOpenCode ? t.aiLinkKeyButton : t.aiUseKeyButton}
        </button>
      </div>
    </form>
  );

  const signInBox = (
    <div className="row">
      <button type="button" className="quiet" disabled={busy || !!pending} onClick={() => void signIn()}>
        {isOpenCode ? t.aiLinkSignIn : fill(t.aiSignInWith, { name })}
      </button>
      <span className="small muted">
        {isOpenCode ? t.aiLinkSignInHelp : fill(t.aiSignInHelpCli, { name })}
      </span>
    </div>
  );

  const connect = (
    <div className="stack">
      {canSignIn ? (
        signInBox
      ) : provider.methods.includes('cli') ? (
        <p className="small muted">{t.aiCliMissing}</p>
      ) : null}
      {keyForm}
    </div>
  );

  const pendingBox = pending && (
    <div className="stack tight" role="status" aria-live="polite">
      <p>{isOpenCode ? t.aiLinkPending : fill(t.aiSignInHelpCli, { name })}</p>
      <p>
        <a href={pending.url} target="_blank" rel="noreferrer">
          {isOpenCode ? t.aiLinkOpen : pending.url}
        </a>
      </p>
      {pending.code && (
        <p className="small">
          {isOpenCode ? null : `${t.aiLoginCodeLabel} `}
          <bdi dir="ltr">{pending.code}</bdi>
        </p>
      )}
      {pending.input === 'code' && (
        <form
          className="stack tight"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            const given = loginCode.trim();
            if (!given) return;
            void run(async () => {
              await post(linkedPath, { action: 'complete', state: pending.state, code: given });
              setLoginCode('');
            });
          }}
        >
          <label>
            {t.aiLoginCodeField}
            <input
              dir="ltr"
              value={loginCode}
              onChange={(event) => setLoginCode(event.target.value)}
              required
            />
          </label>
          <div>
            <button className="quiet" disabled={busy || !loginCode.trim()}>
              {t.aiLoginCodeButton}
            </button>
          </div>
        </form>
      )}
      <p className="small muted">{isOpenCode ? t.aiLinkPending : t.aiSignInWaiting}</p>
      <div>
        <button type="button" className="quiet" onClick={() => setPending(undefined)}>
          {t.aiLinkCancel}
        </button>
      </div>
    </div>
  );

  if (isOpenCode) {
    const account = provider.accounts[0];
    return (
      <section className="panel-part stack" aria-label={name}>
        <div className="pair-line">
          <h3>{name}</h3>
          {account?.status === 'active' && (
            <State tone={account.paused ? 'off' : 'good'}>
              {t[account.paused ? 'flowOff' : 'isConnected']}
            </State>
          )}
          {account?.status === 'needs_reconnect' && <State tone="bad">{t.needsYou}</State>}
        </div>
        {pendingBox}
        {account && account.status !== 'disconnected' ? (
          <div className="stack tight">
            <p>
              <strong>{account.label || t.aiLinkedAccount}</strong>,{' '}
              {account.kind === 'oauth' || account.kind === 'cli'
                ? t.aiLinkedSignedIn
                : fill(t.aiKeyEnds, { hint: account.keyHint })}
            </p>
            {account.status === 'active' && !account.paused && (
              <p className="small muted">{fill(t.aiLinkedSince, { time: date(account.connectedAt) })}</p>
            )}
            {account.status === 'needs_reconnect' && (
              <p className="notice warning">{t.aiLinkedNeedsReconnect}</p>
            )}
            {account.paused && <p className="notice warning">{t.aiLinkedPaused}</p>}
            {mayEdit && (
              <div className="actions">
                {account.status === 'active' && (
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() =>
                      void run(() => send({ action: 'pause', id: account.id, paused: !account.paused }))
                    }
                  >
                    <Icon name={account.paused ? 'play' : 'pause'} size={20} />
                    {account.paused ? t.aiLinkedResume : t.aiLinkedPause}
                  </button>
                )}
                {account.status === 'active' && (
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() => void run(() => send({ action: 'refresh', id: account.id }))}
                  >
                    <Icon name="refresh" size={20} />
                    {t.aiLinkedRefresh}
                  </button>
                )}
                {!pending && (
                  <Fold icon="key" label={t.aiLinkedReplace}>
                    {connect}
                  </Fold>
                )}
                <button
                  type="button"
                  className="danger at-end"
                  disabled={busy}
                  onClick={() =>
                    void ask({
                      title: name,
                      detail: t.aiLinkedDisconnectConfirm,
                      confirm: t.disconnect,
                    }).then((agreed) => {
                      if (agreed) void run(() => send({ action: 'disconnect', id: account.id }));
                    })
                  }
                >
                  {t.disconnect}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="stack">
            {account?.status === 'disconnected' && <p className="muted">{t.aiLinkedDisconnected}</p>}
            {mayEdit && !pending && connect}
          </div>
        )}
        {meters && (
          <div className="panel-part stack">
            <h3>{t.aiMeters}</h3>
            {(['rolling', 'weekly', 'monthly'] as const).map((key) => {
              const meter = meters[key];
              if (!meter) return null;
              const meterName = t[meterNames[key]];
              return (
                <div className="stack tight" key={key}>
                  <p className="pair-line small">
                    <span>
                      <strong>{meterName}</strong> {count(meter.percent)}%
                    </span>
                    {meter.resetsAt && (
                      <span className="muted">{fill(t.aiMeterResets, { time: date(meter.resetsAt) })}</span>
                    )}
                  </p>
                  <Meter used={meter.percent} limit={100} label={meterName} />
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  const accountRow = (account: AccountView, at: number) => (
    <li className="line line-wraps" key={account.id}>
      <div className="stack tight line-field">
        <strong>
          <bdi>{account.label || name}</bdi>
        </strong>
        <span className="small muted">
          {account.kind === 'cli' ? t.aiAccountSignIn : fill(t.aiKeyEnds, { hint: account.keyHint })}
          {account.status === 'active' && !account.paused
            ? ` · ${fill(t.aiLinkedSince, { time: date(account.connectedAt) })}`
            : ''}
        </span>
        <State tone={account.status === 'needs_reconnect' ? 'bad' : account.paused ? 'off' : 'good'}>
          {account.status === 'needs_reconnect'
            ? t.aiAccountNeedsReconnect
            : account.paused
              ? t.aiPaused
              : t.isConnected}
        </State>
        {account.paused && <p className="small muted">{t.aiAccountPaused}</p>}
      </div>
      {mayEdit && (
        <div className="actions">
          {activeAccounts.length > 1 && (
            <>
              <button
                type="button"
                className="quiet"
                disabled={busy || at <= 0}
                aria-label={`${t.aiMoveUp}: ${account.label || name}`}
                onClick={() => void run(() => send({ action: 'priority', id: account.id, direction: 'up' }))}
              >
                <Icon name="up" size={20} />
              </button>
              <button
                type="button"
                className="quiet"
                disabled={busy || at >= activeAccounts.length - 1}
                aria-label={`${t.aiMoveDown}: ${account.label || name}`}
                onClick={() =>
                  void run(() => send({ action: 'priority', id: account.id, direction: 'down' }))
                }
              >
                <Icon name="down" size={20} />
              </button>
            </>
          )}
          {account.status === 'active' && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(() => send({ action: 'pause', id: account.id, paused: !account.paused }))
              }
            >
              {account.paused ? t.plAiResume : t.plAiPause}
            </button>
          )}
          {account.status === 'active' && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void run(() => send({ action: 'refresh', id: account.id }))}
            >
              {t.aiLinkedRefresh}
            </button>
          )}
          <button
            type="button"
            className="danger at-end"
            disabled={busy}
            onClick={() =>
              void ask({ title: name, detail: t.aiDisconnectAccountAsk, confirm: t.disconnect }).then(
                (agreed) => {
                  if (agreed) void run(() => send({ action: 'disconnect', id: account.id }));
                },
              )
            }
          >
            {t.disconnect}
          </button>
        </div>
      )}
    </li>
  );

  return (
    <section className="panel-part stack" aria-label={name}>
      <div className="pair-line">
        <h3>{name}</h3>
        {provider.accounts.some((one) => one.status === 'active' && !one.paused) && (
          <State tone="good">{t.isConnected}</State>
        )}
      </div>
      {pendingBox}
      {provider.accounts.length > 0 && <ul className="lines">{provider.accounts.map(accountRow)}</ul>}
      {mayEdit && !pending && connect}
    </section>
  );
}

function FeatureRouting({
  value,
  provided,
}: {
  value: LinkedOverview;
  provided: { text: boolean; speech: boolean };
}) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSendLinked();
  const anyAccount = value.providers.some((provider) => provider.accounts.length > 0);
  return (
    <section className="panel stack" aria-label={t.aiFeaturesTitle}>
      <div className="stack tight">
        <PanelHead icon="settings" title={t.aiFeaturesTitle} />
        <p className="muted">{t.aiFeaturesIntro}</p>
        {!value.mayEdit && (
          <p className="with-icon small">
            <Icon name="lock" size={18} />
            {t.aiOwnerOnly}
          </p>
        )}
      </div>
      {featureGroups.map(({ name, features }) => (
        <div className="panel-part" role="group" aria-label={t[name]} key={name}>
          <h3>{t[name]}</h3>
          <ul className="lines features">
            {features.map((feature) => (
              <FeatureItem key={feature} feature={feature} value={value} provided={provided} />
            ))}
          </ul>
          {name === 'aiGroupAgent' && (
            <Link className="line-link" href="/settings/agent">
              {t.aiToProfile}
            </Link>
          )}
        </div>
      ))}
      {/* Without a linked account there is nothing to fall back from. */}
      {(anyAccount || value.fallback) && (
        <div className="panel-part">
          <label className="is-switch ends-switch">
            <input
              type="checkbox"
              checked={value.fallback}
              disabled={!value.mayEdit || busy}
              onChange={(event) =>
                void run(async () => {
                  await send({ action: 'fallback', fallback: event.target.checked });
                })
              }
            />
            <span>
              {t.aiFallback}
              <span className="hint">{t.aiFallbackHelp}</span>
            </span>
          </label>
        </div>
      )}
    </section>
  );
}

function FeatureItem({
  feature,
  value,
  provided,
}: {
  feature: FeatureId;
  value: LinkedOverview;
  provided: { text: boolean; speech: boolean };
}) {
  const t = useText();
  const fault = useFault();
  const { active, busy, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSendLinked();
  const [nameKey, helpKey] = featureLabels[feature];
  const name = t[nameKey];
  const row = value.features.find((one) => one.feature === feature) ?? {
    feature,
    enabled: false,
    source: 'provision',
    model: null,
    effort: null,
    mode: null,
    usable: false,
    reason: null,
  };
  const used = value.usage?.find((one) => one.feature === feature);
  const modelsFor = (source: string) =>
    value.models.filter((one) => one.provider === source && (feature !== 'transcribe_voice' || one.audio));
  const offered = modelsFor(row.source);
  const hasModel = row.model !== null && offered.some((one) => one.id === row.model);
  const accountReady = (id: string) =>
    value.providers.find((one) => one.id === id)?.accounts.some((one) => one.status === 'active') ?? false;
  const anyProvider = value.providers.some((one) => one.accounts.length > 0);
  // With one service only there is nothing to choose, and eight menus would each say the same word.
  const choosable = !tests.includes(feature) && (anyProvider || row.source !== 'provision');
  const save = (
    changes: Partial<{
      enabled: boolean;
      source: string;
      model: string | null;
      effort: Effort | null;
      mode: 'silent' | 'on' | null;
    }>,
  ) =>
    run(async () => {
      const enabled = changes.enabled ?? row.enabled;
      const source = changes.source ?? row.source;
      const list = modelsFor(source);
      let model = changes.model !== undefined ? changes.model : row.model;
      if (source === 'provision') model = null;
      else if (!model || !list.some((one) => one.id === model)) model = list[0]?.id ?? null;
      const effort =
        source === 'provision'
          ? null
          : changes.effort !== undefined
            ? changes.effort
            : source === row.source
              ? row.effort
              : null;
      await send({
        action: 'save',
        feature,
        enabled,
        source,
        model,
        effort,
        mode:
          feature === 'check_reply'
            ? changes.mode !== undefined
              ? changes.mode
              : enabled
                ? (row.mode ?? 'silent')
                : null
            : undefined,
      });
    });
  return (
    <li className="stack tight">
      <label className="is-switch ends-switch">
        <input
          type="checkbox"
          checked={row.enabled}
          disabled={!value.mayEdit || busy}
          onChange={(event) => void save({ enabled: event.target.checked })}
        />
        <span>
          {name}
          <span className="hint">{t[helpKey]}</span>
        </span>
      </label>
      {(choosable || (feature === 'check_reply' && row.enabled)) && (
        <div className="feature-how">
          {choosable && (
            <label>
              {t.aiFeatureSource}
              <select
                value={row.source}
                disabled={!value.mayEdit || busy}
                aria-label={`${t.aiFeatureSource}: ${name}`}
                onChange={(event) => void save({ source: event.target.value })}
              >
                <option value="provision">{t.aiSourceProvision}</option>
                {value.providers.map((provider) => (
                  <option key={provider.id} value={provider.id} disabled={!accountReady(provider.id)}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {row.source !== 'provision' && (
            <label>
              {t.aiModelField}
              <select
                value={hasModel ? row.model! : ''}
                disabled={!value.mayEdit || busy}
                aria-label={`${t.aiModelField}: ${name}`}
                onChange={(event) => void save({ model: event.target.value })}
              >
                {!hasModel && <option value="">{t.aiModelPick}</option>}
                {offered.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                    {tiers[model.tier] ? ` (${t[tiers[model.tier]]})` : ''}
                    {model.audio ? ` · ${t.aiAudioTag}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {row.source !== 'provision' && (
            <label>
              {t.aiReasoning}
              <select
                value={row.effort ?? ''}
                disabled={!value.mayEdit || busy}
                aria-label={`${t.aiReasoning}: ${name}`}
                onChange={(event) =>
                  void save({ effort: event.target.value === '' ? null : (event.target.value as Effort) })
                }
              >
                <option value="">{t.aiReasoningDefault}</option>
                {effortLevels.map((level) => (
                  <option key={level} value={level}>
                    {t[effortWord[level]]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {feature === 'check_reply' && row.enabled && (
            <label>
              {t.aiCheckMode}
              <select
                value={row.mode ?? 'silent'}
                disabled={!value.mayEdit || busy}
                aria-label={`${t.aiCheckMode}: ${name}`}
                onChange={(event) => void save({ mode: event.target.value as 'silent' | 'on' })}
              >
                <option value="silent">{t.aiChecksSilent}</option>
                <option value="on">{t.aiChecksOn}</option>
              </select>
            </label>
          )}
        </div>
      )}
      {row.enabled &&
        !row.usable &&
        row.reason &&
        row.reason !== 'aiOff' &&
        (row.source !== 'provision' ||
          (feature === 'transcribe_voice' ? provided.speech : provided.text)) && (
          <p>
            <State tone="bad">{fault(row.reason)}</State>
          </p>
        )}
      {used && used.calls > 0 && (
        <p className="small muted">
          {fill(t.aiFeatUse, { calls: count(used.calls), tokens: count(used.tokens) })}
        </p>
      )}
    </li>
  );
}

function Spending({
  overview: { settings, services },
  used,
}: {
  overview: AiOverview;
  used: NonNullable<AiOverview['used']>;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const minutes = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const meters = [
    {
      name: t.aiText,
      value: used.tokens,
      cap: settings.textCap,
      text: fill(t.aiTokensUsed, { used: count(used.tokens), cap: count(settings.textCap) }),
      shown: services.some(({ purpose }) => purpose !== 'speech') || used.tokens > 0,
    },
    {
      name: t.aiSpeech,
      value: used.seconds / 60,
      cap: settings.speechMinutes,
      text: fill(t.aiMinutesUsed, {
        used: minutes.format(used.seconds / 60),
        cap: count(settings.speechMinutes),
      }),
      shown: services.some(({ purpose }) => purpose === 'speech') || used.seconds > 0,
    },
  ].filter(({ shown }) => shown);
  return (
    <section className="stack" aria-label={t.aiSpending}>
      <PanelHead icon="gauge" title={t.aiSpending} />
      {meters.map(({ name, value, cap, text }) => (
        <div className="stack tight" key={name}>
          <p className="pair-line small">
            <strong>{name}</strong>
            <span>{text}</span>
          </p>
          <Meter used={value} limit={cap} label={name} />
        </div>
      ))}
    </section>
  );
}

/** What each use cost, for whoever asks where the tokens went. */
function SpendingTable({ overview: { spending } }: { overview: AiOverview }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const cost = (value: number | null) =>
    value === null
      ? t.aiCostUnknown
      : value > 0 && value < 0.01
        ? fill(t.aiCostTiny, { amount: money(1, 'USD') })
        : money(Math.round(value * 100), 'USD');
  return (
    <div className="panel-part">
      {spending.length === 0 ? (
        <p className="muted">{t.aiNoUse}</p>
      ) : (
        <NumberTable role="region" aria-label={t.aiSpending}>
          <table className="numbers">
            <thead>
              <tr>
                {[t.aiUse, t.aiCost, t.aiTimes, t.aiFailedTimes, t.aiTokens].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spending.map((row) => (
                <tr key={row.operation}>
                  <th scope="row">{t[uses[row.operation]]}</th>
                  <td>{cost(row.cost)}</td>
                  <td>{count(row.calls)}</td>
                  <td>{count(row.failed)}</td>
                  <td>{count(row.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      )}
    </div>
  );
}
