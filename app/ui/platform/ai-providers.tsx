'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientRoutingDetail,
  ClientRoutingView,
  OperatorAiView,
  PlatformAccountView,
  PlatformModelView,
} from '../../../src/ai/platform/console';
import type { en } from '../../language';
import { ConsoleFrame } from '../console-frame';
import { Empty, Skeleton } from '../empty';
import { Fold } from '../fold';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { State } from '../toolbar';

type ProviderId = 'opencode' | 'claude-code' | 'codex' | 'cline' | 'kilo';
type Effort = 'off' | 'low' | 'medium' | 'high' | 'max';
type Feature = 'draft_reply' | 'draft_comment' | 'check_reply' | 'agent_reply' | 'profile_trial';
const efforts: Effort[] = ['off', 'low', 'medium', 'high', 'max'];
const routingFeatures: Feature[] = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'profile_trial',
];
const featureWord: Record<Feature, keyof typeof en> = {
  draft_reply: 'aiFeatDraftReply',
  draft_comment: 'aiFeatDraftComment',
  check_reply: 'aiCheckReply',
  agent_reply: 'aiFeatAgentReply',
  profile_trial: 'aiFeatProfileTrial',
};
const effortWord: Record<Effort, keyof typeof en> = {
  off: 'aiEffortOff',
  low: 'aiEffortLow',
  medium: 'aiEffortMedium',
  high: 'aiEffortHigh',
  max: 'aiEffortMax',
};
const methodWord: Record<string, keyof typeof en> = {
  api_key: 'aiKeyLabel',
  oauth: 'aiAccountSignIn',
  cli: 'aiAccountSignIn',
};
const providerNames: Record<ProviderId, string> = {
  opencode: 'OpenCode',
  'claude-code': 'Claude Code',
  codex: 'ChatGPT Codex',
  cline: 'Cline',
  kilo: 'Kilo Code',
};

type Pending = {
  provider: ProviderId;
  state: string;
  url: string;
  code: string;
  input: 'code' | 'none';
  expiresAt: number;
};

function useOperatorAi() {
  const { run, post, notify, busy, fail, ask } = useSession();
  const [seen, setSeen] = useState<OperatorAiView>();
  const [failed, setFailed] = useState<'operatorDenied' | 'opsLoadError'>();
  const asked = useRef(0);
  const load = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const response = await fetch('/api/operator/ai', { cache: 'no-store' });
      if (turn !== asked.current) return;
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'opsLoadError');
      setSeen(await response.json());
      setFailed(undefined);
    } catch {
      if (turn === asked.current) setFailed('opsLoadError');
    }
  }, []);
  useEffect(() => void load(), [load]);
  const send = (action: object, done?: (result: any) => void, said?: 'saved') =>
    run(async () => {
      const result = await post('/api/operator/ai', action);
      if (result?.accounts && result?.clients) setSeen(result);
      else if (result?.view) setSeen(result.view);
      done?.(result);
      if (said) notify(said);
    });
  const detailOf = async (workspace: string): Promise<ClientRoutingDetail> => {
    const response = await fetch(`/api/operator/ai?workspace=${workspace}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('opsLoadError');
    return response.json();
  };
  return { seen, setSeen, failed, load, send, detailOf, busy, fail, ask, notify, run, post };
}

export function AiProviders() {
  const t = useText();
  const ai = useOperatorAi();
  const [pending, setPending] = useState<Pending>();
  const { post, notify, fail, setSeen } = ai;

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer = 0;
    const check = async () => {
      try {
        const result = await post('/api/operator/ai', { action: 'platform-poll', state: pending.state });
        if (stopped) return;
        if (result.status === 'connected') {
          setSeen(result.view);
          notify('aiAccountAdded');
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
        const key = error instanceof Error ? error.message : 'unavailable';
        if (['aiSignIn', 'aiKey', 'aiCliMissing', 'aiUnreachable', 'operatorDenied'].includes(key)) {
          setPending(undefined);
          void fail(error);
          return;
        }
        timer = window.setTimeout(check, 5000);
      }
    };
    timer = window.setTimeout(check, 1500);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [pending, post, notify, fail, setSeen]);

  const start = (provider: ProviderId, method: 'oauth' | 'cli') =>
    ai.send({ action: 'platform-start', provider, method }, (started) => {
      if (started?.state && started?.url)
        setPending({
          provider,
          state: started.state,
          url: started.url,
          code: started.code ?? '',
          input: started.input === 'code' ? 'code' : 'none',
          expiresAt: Date.now() + Number(started.expiresIn ?? 600) * 1000,
        });
    });

  return (
    <ConsoleFrame title={t.plAi} note={t.plAiHelp} denied={ai.failed === 'operatorDenied'}>
      {ai.failed && ai.failed !== 'operatorDenied' && (
        <LoadFault label={t[ai.failed]} onRetry={() => void ai.load()} />
      )}
      {!ai.seen && !ai.failed && <Skeleton rows={6} label={t.loading} />}
      {ai.seen && (
        <>
          <PlatformPool value={ai.seen} ai={ai} pending={pending} onStart={start} onPending={setPending} />
          <PlatformDefault value={ai.seen} ai={ai} />
          <Clients value={ai.seen} ai={ai} />
        </>
      )}
    </ConsoleFrame>
  );
}

type Ai = ReturnType<typeof useOperatorAi>;

function PlatformPool({
  value,
  ai,
  pending,
  onStart,
  onPending,
}: {
  value: OperatorAiView;
  ai: Ai;
  pending?: Pending;
  onStart: (provider: ProviderId, method: 'oauth' | 'cli') => void;
  onPending: (value: Pending | undefined) => void;
}) {
  const t = useText();
  return (
    <section className="panel stack" aria-labelledby="platform-accounts">
      <div className="stack tight">
        <PanelHead icon="plug" title={<span id="platform-accounts">{t.plAiAccounts}</span>} />
        <p className="muted">{t.plAiAccountsHelp}</p>
        {!value.cliAvailable && <p className="notice">{t.plAiCliMissing}</p>}
      </div>
      {pending && <PendingSignIn pending={pending} ai={ai} onPending={onPending} />}
      {value.accounts.length === 0 && <Empty icon="plug" title={t.plAiNoAccounts} />}
      <ul className="lines">
        {value.accounts.map((account) => (
          <PlatformAccount key={account.id} account={account} all={value.accounts} ai={ai} />
        ))}
      </ul>
      <div className="panel-part stack">
        <h3>{t.aiAddAnother}</h3>
        {value.providers.map((provider) => (
          <ProviderConnect key={provider.id} provider={provider} value={value} ai={ai} onStart={onStart} />
        ))}
      </div>
    </section>
  );
}

function PendingSignIn({
  pending,
  ai,
  onPending,
}: {
  pending: Pending;
  ai: Ai;
  onPending: (value: Pending | undefined) => void;
}) {
  const t = useText();
  const [code, setCode] = useState('');
  return (
    <div className="one-time stack tight" role="status" aria-live="polite">
      <p>{t.plAiPendingOpen}</p>
      <p>
        <a href={pending.url} target="_blank" rel="noreferrer">
          {pending.url}
        </a>
      </p>
      {pending.code && (
        <p className="small">
          {t.plAiPendingCode} <bdi dir="ltr">{pending.code}</bdi>
        </p>
      )}
      {pending.input === 'code' && (
        <form
          className="stack tight"
          onSubmit={(event) => {
            event.preventDefault();
            const given = code.trim();
            if (!given) return;
            void ai.send({ action: 'platform-complete', state: pending.state, code: given }).then((done) => {
              if (done) setCode('');
            });
          }}
        >
          <label>
            {t.plAiPendingPaste}
            <input
              dir="ltr"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              required
            />
          </label>
          <div>
            <button className="quiet" disabled={ai.busy || !code.trim()}>
              {t.plAiPendingSend}
            </button>
          </div>
        </form>
      )}
      <p className="small muted">{t.plAiPendingWait}</p>
      <div>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            void ai.send({ action: 'platform-cancel', state: pending.state });
            onPending(undefined);
          }}
        >
          {t.plAiCancel}
        </button>
      </div>
    </div>
  );
}

function PlatformAccount({
  account,
  all,
  ai,
}: {
  account: PlatformAccountView;
  all: PlatformAccountView[];
  ai: Ai;
}) {
  const t = useText();
  const name = providerNames[account.provider];
  const siblings = all.filter((one) => one.provider === account.provider && one.status !== 'disconnected');
  const position = siblings.findIndex((one) => one.id === account.id);
  const remove = () =>
    void ai.ask({ title: name, detail: t.plAiDisconnectAsk, confirm: t.plAiDisconnect }).then((yes) => {
      if (yes) void ai.send({ action: 'platform-disconnect', id: account.id });
    });
  return (
    <li className="line line-wraps">
      <div className="stack tight line-field">
        <strong>
          <bdi>{account.label || name}</bdi>
        </strong>
        <span className="small muted">
          {name} · {t[methodWord[account.kind] ?? 'aiKeyLabel']} ·{' '}
          {fill(t.plAiModelCount, { count: String(account.models.length) })}
          {account.keyHint ? ` · ${fill(t.aiKeyEnds, { hint: account.keyHint })}` : ''}
        </span>
        <State tone={account.status === 'needs_reconnect' ? 'bad' : account.paused ? 'off' : 'good'}>
          {account.status === 'needs_reconnect'
            ? t.plAiNeedsReconnect
            : account.paused
              ? t.plAiPaused
              : t.isConnected}
        </State>
      </div>
      <div className="actions">
        <button
          type="button"
          className="quiet"
          disabled={ai.busy || position <= 0}
          aria-label={`${t.plAiUp}: ${account.label || name}`}
          onClick={() => void ai.send({ action: 'platform-priority', id: account.id, direction: 'up' })}
        >
          <Icon name="up" size={20} />
        </button>
        <button
          type="button"
          className="quiet"
          disabled={ai.busy || position < 0 || position >= siblings.length - 1}
          aria-label={`${t.plAiDown}: ${account.label || name}`}
          onClick={() => void ai.send({ action: 'platform-priority', id: account.id, direction: 'down' })}
        >
          <Icon name="down" size={20} />
        </button>
        {account.status === 'active' && (
          <button
            type="button"
            className="quiet"
            disabled={ai.busy}
            onClick={() =>
              void ai.send({ action: 'platform-pause', id: account.id, paused: !account.paused })
            }
          >
            {account.paused ? t.plAiResume : t.plAiPause}
          </button>
        )}
        {account.status === 'active' && (
          <button
            type="button"
            className="quiet"
            disabled={ai.busy}
            onClick={() => void ai.send({ action: 'platform-refresh', id: account.id }, undefined, 'saved')}
          >
            {t.plAiRefresh}
          </button>
        )}
        <button type="button" className="danger at-end" disabled={ai.busy} onClick={remove}>
          {t.plAiDisconnect}
        </button>
      </div>
    </li>
  );
}

function ProviderConnect({
  provider,
  value,
  ai,
  onStart,
}: {
  provider: OperatorAiView['providers'][number];
  value: OperatorAiView;
  ai: Ai;
  onStart: (provider: ProviderId, method: 'oauth' | 'cli') => void;
}) {
  const t = useText();
  const [key, setKey] = useState('');
  const name = providerNames[provider.id];
  const signInMethod = provider.methods.includes('oauth') ? 'oauth' : 'cli';
  const canSignIn =
    provider.methods.includes('cli') || provider.methods.includes('oauth') ? provider.cliAvailable : false;
  return (
    <Fold label={fill(t.plAiSignIn, { name })} icon="plus" name="platform-connect">
      <div className="stack">
        {canSignIn && (
          <div className="row">
            <button
              type="button"
              className="quiet"
              disabled={ai.busy}
              onClick={() => onStart(provider.id, signInMethod)}
            >
              {fill(t.plAiSignIn, { name })}
            </button>
            <span className="small muted">{t.plAiPendingWait}</span>
          </div>
        )}
        <form
          className="stack tight"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            const given = key.trim();
            const form = event.currentTarget;
            if (!given) return;
            void ai
              .send({ action: 'platform-key', provider: provider.id, key: given }, undefined, 'saved')
              .then((done) => {
                if (done) {
                  setKey('');
                  form.reset();
                }
              });
          }}
        >
          <label>
            {t.plAiKeyField}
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
            <span className="hint">{fill(t.plAiKeyHelp, { name })}</span>
          </label>
          <div>
            <button className="quiet" disabled={ai.busy || !key.trim()}>
              {t.plAiKeyButton}
            </button>
          </div>
        </form>
      </div>
    </Fold>
  );
}

function PlatformDefault({ value, ai }: { value: OperatorAiView; ai: Ai }) {
  const t = useText();
  const withModels = value.providers.filter((provider) => provider.models.length > 0);
  const [provider, setProvider] = useState<ProviderId | ''>(value.default.provider ?? '');
  const [model, setModel] = useState(value.default.model ?? '');
  const [effort, setEffort] = useState<Effort | ''>(value.default.effort ?? '');
  const models = withModels.find((one) => one.id === provider)?.models ?? [];
  const chosenModel = models.some((one) => one.id === model) ? model : (models[0]?.id ?? '');
  const stale =
    (value.default.provider ?? '') !== provider ||
    (value.default.model ?? '') !== (provider ? chosenModel : '') ||
    (value.default.effort ?? '') !== effort;
  return (
    <section className="panel stack" aria-labelledby="platform-default">
      <div className="stack tight">
        <PanelHead icon="dials" title={<span id="platform-default">{t.plAiDefaultTitle}</span>} />
        <p className="muted">{t.plAiDefaultHelp}</p>
      </div>
      {withModels.length === 0 && <p className="muted">{t.plAiNoModels}</p>}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void ai.send(
            {
              action: 'default-save',
              provider: provider || null,
              model: provider ? chosenModel : null,
              effort: provider && effort ? effort : null,
            },
            undefined,
            'saved',
          );
        }}
      >
        <div className="fields">
          <label>
            {t.plAiProvider}
            <select
              value={provider}
              onChange={(event) => {
                const next = event.target.value as ProviderId | '';
                setProvider(next);
                const first = withModels.find((one) => one.id === next)?.models[0]?.id ?? '';
                setModel(first);
              }}
            >
              <option value="">{t.plAiDefaultNone}</option>
              {withModels.map((one) => (
                <option key={one.id} value={one.id}>
                  {providerNames[one.id]}
                </option>
              ))}
            </select>
          </label>
          {provider && (
            <label>
              {t.plAiModel}
              <select value={chosenModel} onChange={(event) => setModel(event.target.value)}>
                {!chosenModel && <option value="">{t.plAiModelPick}</option>}
                {models.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {provider && (
            <label>
              {t.plAiEffort}
              <select value={effort} onChange={(event) => setEffort(event.target.value as Effort | '')}>
                <option value="">{t.aiReasoningDefault}</option>
                {efforts.map((level) => (
                  <option key={level} value={level}>
                    {t[effortWord[level]]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div>
          <Save className="quiet" disabled={!stale}>
            {t.plAiSaveDefault}
          </Save>
        </div>
      </form>
    </section>
  );
}

function Clients({ value, ai }: { value: OperatorAiView; ai: Ai }) {
  const t = useText();
  return (
    <section className="panel stack" aria-labelledby="client-ai">
      <div className="stack tight">
        <PanelHead icon="building" title={<span id="client-ai">{t.plAiClientsTitle}</span>} />
        <p className="muted">{t.plAiClientsHelp}</p>
        <p className="small muted">{t.plAiFeaturesNote}</p>
      </div>
      {value.clients.length === 0 ? (
        <Empty icon="building" title={t.plAiNoClients} />
      ) : (
        <ul className="lines">
          {value.clients.map((client) => (
            <ClientRow key={client.id} client={client} value={value} ai={ai} />
          ))}
        </ul>
      )}
    </section>
  );
}

function routingWords(client: ClientRoutingView, value: OperatorAiView, t: ReturnType<typeof useText>) {
  if (!client.assigned) return t.plAiUnassigned;
  if (client.pool === 'own') return t.plAiRoutingOwn;
  if (!client.provider || !client.model) return t.plAiRoutingDefault;
  const effort = client.effort ? ` · ${t[effortWord[client.effort]]}` : '';
  return `${providerNames[client.provider]} · ${client.model}${effort}`;
}

function ClientRow({ client, value, ai }: { client: ClientRoutingView; value: OperatorAiView; ai: Ai }) {
  const t = useText();
  const [detail, setDetail] = useState<ClientRoutingDetail>();
  const [open, setOpen] = useState(false);
  const fetchDetail = useCallback(async () => {
    try {
      setDetail(await ai.detailOf(client.id));
    } catch (error) {
      void ai.fail(error);
    }
  }, [ai, client.id]);
  const toggle = (next: boolean) => {
    setOpen(next);
    if (next) void fetchDetail();
  };
  return (
    <li className="line line-wraps">
      <div className="stack tight line-field">
        <strong>
          <bdi>{client.name}</bdi>
        </strong>
        <span className="small muted">
          {t.plAiPool}: {client.pool === 'own' ? t.plAiPoolOwn : t.plAiPoolPlatform} ·{' '}
          {routingWords(client, value, t)}
          {client.overrides > 0 ? ` · ${fill(t.plAiOverrideCount, { count: String(client.overrides) })}` : ''}
        </span>
        {open && !detail && <Skeleton rows={3} label={t.loading} />}
        {open && detail && (
          <ClientForm
            client={client}
            value={value}
            detail={detail}
            ai={ai}
            onSaved={async () => {
              setOpen(false);
              await ai.load();
            }}
            onReset={() => {
              setOpen(false);
              void ai.load();
            }}
          />
        )}
      </div>
      <div className="actions">
        <Fold label={t.plAiEdit} icon="edit" open={open} onToggle={toggle}>
          {!detail && <Skeleton rows={3} label={t.loading} />}
        </Fold>
      </div>
    </li>
  );
}

function ModelSelect({
  id,
  value,
  onChange,
  models,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  models: PlatformModelView[];
}) {
  const t = useText();
  return (
    <select
      id={id}
      value={models.some((one) => one.id === value) ? value : (models[0]?.id ?? '')}
      onChange={(event) => onChange(event.target.value)}
    >
      {models.length === 0 && <option value="">{t.plAiModelPick}</option>}
      {models.map((one) => (
        <option key={one.id} value={one.id}>
          {one.name}
        </option>
      ))}
    </select>
  );
}

type Override = { provider: ProviderId; model: string; effort: Effort | '' };

function ClientForm({
  client,
  value,
  detail,
  ai,
  onSaved,
  onReset,
}: {
  client: ClientRoutingView;
  value: OperatorAiView;
  detail: ClientRoutingDetail;
  ai: Ai;
  onSaved: () => Promise<void>;
  onReset: () => void;
}) {
  const t = useText();
  const withModels = value.providers.filter((provider) => provider.models.length > 0);
  const initialPool: 'platform' | 'own' = detail.assigned ? detail.pool : 'platform';
  const [pool, setPool] = useState<'platform' | 'own'>(initialPool);
  const [provider, setProvider] = useState<ProviderId | ''>(detail.provider ?? '');
  const [model, setModel] = useState(detail.model ?? '');
  const [effort, setEffort] = useState<Effort | ''>(detail.effort ?? '');
  const [overrides, setOverrides] = useState<Partial<Record<Feature, Override>>>(
    Object.fromEntries(
      detail.features.map((row) => [
        row.feature,
        { provider: row.provider, model: row.model, effort: row.effort ?? '' },
      ]),
    ),
  );
  const modelsOf = (id: ProviderId | '') => withModels.find((one) => one.id === id)?.models ?? [];
  const chosenModel = modelsOf(provider).some((one) => one.id === model)
    ? model
    : (modelsOf(provider)[0]?.id ?? '');
  const save = (reset = false) =>
    ai.run(async () => {
      const list = reset
        ? []
        : pool === 'platform'
          ? routingFeatures.flatMap((feature) => {
              const row = overrides[feature];
              if (!row?.provider) return [];
              const found = modelsOf(row.provider).some((one) => one.id === row.model)
                ? row.model
                : (modelsOf(row.provider)[0]?.id ?? '');
              if (!found) return [];
              return [
                {
                  feature,
                  provider: row.provider,
                  model: found,
                  effort: row.effort ? row.effort : null,
                },
              ];
            })
          : [];
      const result = await ai.post('/api/operator/ai', {
        action: reset ? 'client-reset' : 'client-save',
        workspace: client.id,
        ...(reset
          ? {}
          : {
              pool,
              provider: pool === 'platform' && provider ? provider : null,
              model: pool === 'platform' && provider ? chosenModel : null,
              effort: pool === 'platform' && provider && effort ? effort : null,
              overrides: list,
            }),
      });
      void result;
      ai.notify('saved');
      if (reset) onReset();
      else await onSaved();
    });
  const reset = () =>
    void ai
      .ask({
        title: t.plAiEditTitle.replace('{name}', client.name),
        detail: t.plAiResetAsk,
        confirm: t.plAiReset,
      })
      .then((yes) => {
        if (yes) void save(true);
      });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
    >
      <fieldset className="stack tight">
        <legend>{t.plAiPool}</legend>
        <label className="toggle">
          <input
            type="radio"
            name={`pool-${client.id}`}
            checked={pool === 'platform'}
            onChange={() => setPool('platform')}
          />
          {t.plAiPoolPlatform}
        </label>
        <span className="small muted">{t.plAiPoolPlatformHelp}</span>
        <label className="toggle">
          <input
            type="radio"
            name={`pool-${client.id}`}
            checked={pool === 'own'}
            onChange={() => setPool('own')}
          />
          {t.plAiPoolOwn}
        </label>
        <span className="small muted">{t.plAiPoolOwnHelp}</span>
      </fieldset>
      {pool === 'platform' && (
        <>
          <div className="fields">
            <label>
              {t.plAiClientDefault}
              <select
                value={provider}
                onChange={(event) => {
                  const next = event.target.value as ProviderId | '';
                  setProvider(next);
                  setModel(modelsOf(next)[0]?.id ?? '');
                }}
              >
                <option value="">{t.plAiRoutingDefault}</option>
                {withModels.map((one) => (
                  <option key={one.id} value={one.id}>
                    {providerNames[one.id]}
                  </option>
                ))}
              </select>
            </label>
            {provider && (
              <label>
                {t.plAiModel}
                <ModelSelect value={chosenModel} onChange={setModel} models={modelsOf(provider)} />
              </label>
            )}
            {provider && (
              <label>
                {t.plAiEffort}
                <select value={effort} onChange={(event) => setEffort(event.target.value as Effort | '')}>
                  <option value="">{t.aiReasoningDefault}</option>
                  {efforts.map((level) => (
                    <option key={level} value={level}>
                      {t[effortWord[level]]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <fieldset className="stack tight">
            <legend>{t.plAiPerFeature}</legend>
            {routingFeatures.map((feature) => {
              const row = overrides[feature];
              const label = t[featureWord[feature]];
              const setRow = (next: Override | undefined) =>
                setOverrides((current) => ({ ...current, [feature]: next }));
              return (
                <div className="stack tight" key={feature}>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={!!row}
                      onChange={(event) => {
                        if (!event.target.checked) return setRow(undefined);
                        const first = withModels[0];
                        if (!first) return;
                        setRow({ provider: first.id, model: first.models[0]?.id ?? '', effort: '' });
                      }}
                    />
                    {fill(t.plAiOverrideFor, { feature: label })}
                  </label>
                  {row && (
                    <div className="fields">
                      <label>
                        {t.plAiProvider}
                        <select
                          value={row.provider}
                          aria-label={`${t.plAiProvider}: ${label}`}
                          onChange={(event) => {
                            const next = event.target.value as ProviderId;
                            setRow({ ...row, provider: next, model: modelsOf(next)[0]?.id ?? '' });
                          }}
                        >
                          {withModels.map((one) => (
                            <option key={one.id} value={one.id}>
                              {providerNames[one.id]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t.plAiModel}
                        <ModelSelect
                          value={row.model}
                          models={modelsOf(row.provider)}
                          onChange={(next) => setRow({ ...row, model: next })}
                        />
                      </label>
                      <label>
                        {t.plAiEffort}
                        <select
                          value={row.effort}
                          aria-label={`${t.plAiEffort}: ${label}`}
                          onChange={(event) => setRow({ ...row, effort: event.target.value as Effort | '' })}
                        >
                          <option value="">{t.aiReasoningDefault}</option>
                          {efforts.map((level) => (
                            <option key={level} value={level}>
                              {t[effortWord[level]]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        </>
      )}
      <div className="actions">
        <Save className="primary">{t.plAiSaveRouting}</Save>
        {detail.assigned && (
          <button type="button" className="quiet" disabled={ai.busy} onClick={reset}>
            {t.plAiReset}
          </button>
        )}
      </div>
    </form>
  );
}
