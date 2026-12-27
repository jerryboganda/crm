'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { FeatureId } from '../../src/ai/features';
import type { Operation } from '../../src/ai/gateway';
import type { LinkedOverview } from '../../src/ai/linked/accounts';
import type { AiOverview, AiService } from '../../src/ai/settings';
import type { en } from '../language';
import { useRecord } from './data';
import { useFault } from './fault';
import { Page } from './frame';
import { NumberTable } from './number-table';
import { fill, usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Purpose = AiService['purpose'];
type SignedIn = { signIn: string; models: string[] | null };
const path = '/api/ai';
const linkedPath = '/api/ai/linked';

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
  return (
    <Page title={t.aiTitle} note={t.aiHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.aiLoadError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <State overview={value} linked={linked.value} />
          <section className="section" aria-label={t.aiYourProviders}>
            <div>
              <h2>{t.aiYourProviders}</h2>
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
          {value.services.length > 0 && <Limits overview={value} />}
          {value.services.length > 0 && value.used && <Spending overview={value} used={value.used} />}
        </>
      )}
      {linked.error && !linked.value && (
        <section className="section" role="alert">
          <p>{t.aiLoadError}</p>
          <div>
            <button className="quiet" onClick={linked.retry}>
              {t.retry}
            </button>
          </div>
        </section>
      )}
      {linked.value ? (
        <>
          <LinkedAccounts value={linked.value} />
          <FeatureRouting
            value={linked.value}
            provided={{
              text: !!value?.services.some((one) => one.purpose === 'text'),
              speech: !!value?.services.some((one) => one.purpose === 'speech'),
            }}
          />
        </>
      ) : (
        !linked.error && <ThreadLoader label={t.loading} />
      )}
    </Page>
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

function State({
  overview: { settings, services, mayEdit },
  linked,
}: {
  overview: AiOverview;
  linked?: LinkedOverview;
}) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSend();
  const anyService = services.length > 0 || !!linked?.account;
  const switched = linked?.features.filter((row) => row.enabled && gatedFeatures.includes(row.feature)) ?? [];
  const working = settings.drafts || settings.voice || settings.checks !== 'off' || switched.length > 0;
  const paused = settings.paused && !switched.some((row) => row.source !== 'provision');
  const on = anyService && working && !paused;
  const [title, help] = !anyService
    ? [t.aiNone, t.aiNoneHelp]
    : paused
      ? [t.aiStopped, t.aiStoppedHelp]
      : working
        ? [t.aiRunning, null]
        : [t.aiIdle, t.aiIdleHelp];
  return (
    <section className="flow-state" data-on={on ? '' : undefined} aria-live="polite">
      <div>
        <h2>{title}</h2>
        {help && <p className="small">{help}</p>}
      </div>
      {mayEdit && services.length > 0 && (working || settings.paused) && (
        <button
          className={settings.paused ? 'primary' : 'quiet'}
          disabled={busy}
          onClick={() => void run(() => send({ action: 'pause', paused: !settings.paused }))}
        >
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
    <section className="section" aria-label={t[name]}>
      <div>
        <h2>{t[name]}</h2>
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
        <details
          key={signedIn?.signIn ?? service?.connected_at}
          open={!!signedIn || (purpose === 'text' && !service)}
        >
          <summary>{fill(service ? t.aiChangeNamed : t.aiConnectNamed, { name: t[name] })}</summary>
          <ConnectForm purpose={purpose} overview={overview} signedIn={signedIn} />
        </details>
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
        <m.div className="stack" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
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

const featureOrder: FeatureId[] = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'agent_test',
  'calibration',
  'profile_trial',
  'transcribe_voice',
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
  const { busy, submit } = useWorkspace();
  const send = useSend();
  return (
    <section className="section" aria-label={t.aiLimits}>
      <h2>{t.aiLimits}</h2>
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
              <button className="primary" disabled={busy}>
                {t.aiSaveLimits}
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}

function LinkedAccounts({ value }: { value: LinkedOverview }) {
  const t = useText();
  const { active, busy, run, fail, ask, post, cache, refresh, notify } = useWorkspace();
  const { date, count, money } = useFormats(active.time_zone);
  const send = useSendLinked();
  const [pending, setPending] = useState<{ state: string; url: string; code: string; expiresAt: number }>();
  const [key, setKey] = useState('');
  const { account, mayEdit, meters, usage } = value;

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
      const started = await post(linkedPath, { action: 'start' });
      setPending({
        state: started.state,
        url: started.url,
        code: started.code,
        expiresAt: Date.now() + started.expiresIn * 1000,
      });
    });
  const spent = usage?.reduce((sum, row) => sum + row.cost, 0) ?? 0;
  const amount =
    spent > 0 && spent < 0.01
      ? fill(t.aiCostTiny, { amount: money(1, 'USD') })
      : money(Math.round(spent * 100), 'USD');

  const connect = (
    <div className="stack tight">
      <div className="row">
        <button type="button" className="primary" disabled={busy || !!pending} onClick={() => void signIn()}>
          {t.aiLinkSignIn}
        </button>
        <span className="small muted">{t.aiLinkSignInHelp}</span>
      </div>
      <form
        className="row"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const field = key.trim();
          const form = event.currentTarget;
          if (!field) return;
          void run(async () => {
            await send({ action: 'key', key: field }, 'aiLinkConnected');
            setKey('');
            form.reset();
          });
        }}
      >
        <label>
          {t.aiLinkKey}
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
          <span className="hint">{t.aiLinkKeyHelp}</span>
        </label>
        <button className="quiet" disabled={busy || !key.trim()}>
          {t.aiLinkKeyButton}
        </button>
      </form>
    </div>
  );

  return (
    <section className="section" aria-label={t.aiLinkedTitle}>
      <div>
        <h2>{t.aiLinkedTitle}</h2>
        <p className="muted">{t.aiLinkedNote}</p>
      </div>
      {pending && (
        <div className="stack tight" role="status" aria-live="polite">
          <p>{t.aiLinkPending}</p>
          <p>
            <a href={pending.url} target="_blank" rel="noreferrer">
              {t.aiLinkOpen}
            </a>
          </p>
          <p className="small">
            <bdi>{pending.code}</bdi>
          </p>
          <div>
            <button type="button" className="quiet" onClick={() => setPending(undefined)}>
              {t.aiLinkCancel}
            </button>
          </div>
        </div>
      )}
      {account && account.status !== 'disconnected' ? (
        <div className="stack tight">
          <p>
            <strong>{account.label || t.aiLinkedAccount}</strong>,{' '}
            {account.kind === 'oauth' ? t.aiLinkedSignedIn : fill(t.aiKeyEnds, { hint: account.keyHint })}
          </p>
          {account.status === 'active' && !account.paused && (
            <p className="small muted">{fill(t.aiLinkedSince, { time: date(account.connectedAt) })}</p>
          )}
          {account.status === 'needs_reconnect' && (
            <p className="notice warning">{t.aiLinkedNeedsReconnect}</p>
          )}
          {account.paused && <p className="notice warning">{t.aiLinkedPaused}</p>}
          {mayEdit && (
            <div className="row">
              {account.status === 'active' && (
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() => void run(() => send({ action: 'pause', paused: !account.paused }))}
                >
                  {account.paused ? t.aiLinkedResume : t.aiLinkedPause}
                </button>
              )}
              {account.status === 'active' && (
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() => void run(() => send({ action: 'refresh' }))}
                >
                  {t.aiLinkedRefresh}
                </button>
              )}
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() =>
                  void ask({
                    title: t.aiLinkedTitle,
                    detail: t.aiLinkedDisconnectConfirm,
                    confirm: t.disconnect,
                  }).then((agreed) => {
                    if (agreed) void run(() => send({ action: 'disconnect' }));
                  })
                }
              >
                {t.disconnect}
              </button>
            </div>
          )}
          {mayEdit && !pending && (
            <details>
              <summary>{t.aiLinkedReplace}</summary>
              {connect}
            </details>
          )}
        </div>
      ) : (
        <div className="stack tight">
          {account?.status === 'disconnected' && <p className="muted">{t.aiLinkedDisconnected}</p>}
          {!account && <p className="muted">{t.aiLinkedNone}</p>}
          {mayEdit && !pending && connect}
        </div>
      )}
      {usage && <p className="small">{fill(t.aiLinkedSpend, { amount })}</p>}
      {meters && (
        <div className="stack tight">
          <h3>{t.aiMeters}</h3>
          {(['rolling', 'weekly', 'monthly'] as const).map((key) => {
            const meter = meters[key];
            if (!meter) return null;
            const name = t[meterNames[key]];
            return (
              <div key={key}>
                <p className="small">
                  <strong>{name}</strong> {count(meter.percent)}%
                  {meter.resetsAt && <>, {fill(t.aiMeterResets, { time: date(meter.resetsAt) })}</>}
                </p>
                <progress value={meter.percent} max={100} aria-label={name} />
              </div>
            );
          })}
        </div>
      )}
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
  return (
    <section className="section" aria-label={t.aiFeaturesTitle}>
      <div>
        <h2>{t.aiFeaturesTitle}</h2>
        <p className="muted">{t.aiFeaturesIntro}</p>
        <Link className="line-link" href="/settings/agent">
          {t.aiToProfile}
        </Link>
      </div>
      <ul className="lines features">
        {featureOrder.map((feature) => (
          <FeatureItem key={feature} feature={feature} value={value} provided={provided} />
        ))}
      </ul>
      <label className="choice">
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
    mode: null,
    usable: false,
    reason: null,
  };
  const used = value.usage?.find((one) => one.feature === feature);
  const offered = value.models.filter((model) => feature !== 'transcribe_voice' || model.audio);
  const hasModel = row.model !== null && offered.some((model) => model.id === row.model);
  const accountReady = !!value.account && value.account.status === 'active';
  const save = (
    changes: Partial<{
      enabled: boolean;
      source: string;
      model: string | null;
      mode: 'silent' | 'on' | null;
    }>,
  ) =>
    run(async () => {
      const enabled = changes.enabled ?? row.enabled;
      const source = changes.source ?? row.source;
      let model = changes.model !== undefined ? changes.model : row.model;
      if (source === 'provision') model = null;
      else if (!model || !offered.some((one) => one.id === model)) model = offered[0]?.id ?? null;
      await send({
        action: 'save',
        feature,
        enabled,
        source,
        model,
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
      <label className="choice">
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
      {!tests.includes(feature) && (
        <div className="fields">
          <label>
            {t.aiFeatureSource}
            <select
              value={row.source}
              disabled={!value.mayEdit || busy}
              aria-label={`${t.aiFeatureSource}: ${name}`}
              onChange={(event) => void save({ source: event.target.value })}
            >
              <option value="provision">{t.aiSourceProvision}</option>
              <option value="opencode" disabled={!accountReady}>
                {t.aiSourceOpenCode}
              </option>
            </select>
          </label>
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
                    {model.name} ({t[tiers[model.tier]]}){model.audio ? ` · ${t.aiAudioTag}` : ''}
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
          <p className="notice warning">{fault(row.reason)}</p>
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
  overview: { settings, services, spending },
  used,
}: {
  overview: AiOverview;
  used: NonNullable<AiOverview['used']>;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const minutes = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const cost = (value: number | null) =>
    value === null
      ? t.aiCostUnknown
      : value > 0 && value < 0.01
        ? fill(t.aiCostTiny, { amount: money(1, 'USD') })
        : money(Math.round(value * 100), 'USD');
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
    <section className="section" aria-label={t.aiSpending}>
      <h2>{t.aiSpending}</h2>
      {meters.map(({ name, value, cap, text }) => (
        <div className="stack tight" key={name}>
          <p className="small">
            <strong>{name}</strong> {text}
          </p>
          <progress value={Math.min(value, cap)} max={cap} aria-label={name} />
        </div>
      ))}
      {spending.length === 0 ? (
        <p className="muted">{t.aiNoUse}</p>
      ) : (
        <NumberTable role="region" aria-label={t.aiSpending}>
          <table>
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
    </section>
  );
}
