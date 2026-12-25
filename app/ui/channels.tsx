'use client';

import { useEffect, useState } from 'react';
import type {
  ChannelAccess,
  ChannelSettings,
  ConnectedChannel,
  ManagedKind,
} from '../../src/channel-settings';
import type { ChannelKind } from '../../src/channels';
import type { en } from '../language';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { Removals } from './removals';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;

export const kinds: Record<ChannelKind, Label> = {
  whatsapp: 'kindWhatsapp',
  instagram: 'kindInstagram',
  messenger: 'kindMessenger',
  web: 'kindWeb',
  email: 'kindEmail',
  telegram: 'kindTelegram',
  sms: 'kindSms',
  test: 'kindTest',
};

/** Provider names for what an app must be granted. They are identifiers, so they stay in English. */
const permissions: Partial<Record<ManagedKind, string[]>> = {
  whatsapp: ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management'],
  instagram: ['instagram_business_basic', 'instagram_business_manage_messages'],
  messenger: [
    'pages_messaging',
    'pages_show_list',
    'pages_manage_metadata',
    'pages_read_engagement',
    'business_management',
  ],
};
const approvals: Record<ChannelAccess['approval'], Label> = {
  none: 'approvalNone',
  submitted: 'approvalSubmitted',
  approved: 'approvalApproved',
  refused: 'approvalRefused',
};
const path = '/api/channels';

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function Channels() {
  const t = useText();
  const { value, error, retry } = useRecord<ChannelSettings>(path);
  const importing = value?.channels.some(
    ({ history }) => history && ['requested', 'running'].includes(history.state),
  );
  useEffect(() => {
    if (!importing) return;
    const timer = window.setInterval(retry, 5_000);
    return () => window.clearInterval(timer);
  }, [importing, retry]);

  return (
    <Page title={t.channelsTitle} note={t.channelsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.channelsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      <Removals settings />
      {value && !value.ready && <p>{t.channelsAbsent}</p>}
      {value?.channels
        .filter(({ kind }) => !value.access.some((access) => access.kind === kind))
        .map((channel) => (
          <section className="section" key={channel.id} aria-label={channel.name ?? t[kinds[channel.kind]]}>
            <h2>{t[kinds[channel.kind]]}</h2>
            <Connected channel={channel} />
          </section>
        ))}
      {value?.access.map((access) => (
        <Kind
          key={access.kind}
          access={access}
          ready={value.ready}
          signIn={access.kind === 'whatsapp' && value.ready ? value.signIn : null}
          channels={value.channels.filter(({ kind }) => kind === access.kind)}
        />
      ))}
    </Page>
  );
}

function Kind({
  access,
  channels,
  ready,
  signIn,
}: {
  access: ChannelAccess;
  channels: ConnectedChannel[];
  ready: boolean;
  signIn: string | null;
}) {
  const t = useText();
  const { kind } = access;
  const label = t[kinds[kind]];
  const form = forms[kind];
  return (
    <section className="section" aria-label={label}>
      <h2>{label}</h2>
      {channels.length === 0 && (
        <p className="muted">{access.approval === 'submitted' ? t.channelWaiting : t.channelNone}</p>
      )}
      {channels.map((channel) => (
        <Connected channel={channel} signIn={signIn} key={channel.id} />
      ))}
      {signIn && <WhatsappLink at={signIn} />}
      {!form
        ? channels.length === 0 && <p>{t.metaHelp}</p>
        : ready && (
            <details key={channels.length}>
              <summary>{signIn ? t.waKeys : fill(t.connectChannel, { channel: label })}</summary>
              <ConnectForm kind={kind} />
            </details>
          )}
      {kind === 'whatsapp' && (
        <details>
          <summary>{t.phoneStays}</summary>
          <p>{t.phoneStaysList}</p>
        </details>
      )}
      <Access access={access} />
    </section>
  );
}

/** A plain link, because the sign-in page needs its own security headers and those come with a full page load. */
function WhatsappLink({ at, channel }: { at: string; channel?: string }) {
  const t = useText();
  const { active } = useWorkspace();
  if (window.location.origin !== at)
    return (
      <p>
        {t.waElsewhere} <bdi>{new URL(at).host}</bdi>
      </p>
    );
  const query = new URLSearchParams({ workspace: active.id, ...(channel && { channel }) });
  return (
    <div>
      <a className={channel ? 'button primary' : 'button quiet'} href={`/connect/whatsapp?${query}`}>
        {channel ? t.waRenew : t.waConnect}
      </a>
    </div>
  );
}

function Connected({ channel, signIn }: { channel: ConnectedChannel; signIn?: string | null }) {
  const t = useText();
  const { active, snapshot, busy, run, submit, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const send = useSend();
  const attention = channel.state === 'attention';
  const name = channel.name ?? t[kinds[channel.kind]];
  return (
    <div className="stack tight channel-card">
      <p>
        <strong className={attention ? 'channel-bad' : 'channel-good'}>
          {attention ? t.channelAttention : t.channelConnected}
        </strong>
        {channel.address && (
          <>
            {' · '}
            <bdi>{channel.address}</bdi>
          </>
        )}
        <br />
        <span className="small muted">
          {attention ? t.channelReconnect : fill(t.channelSince, { time: date(channel.connected_at) })}
        </span>
      </p>
      {attention && signIn && <WhatsappLink at={signIn} channel={channel.id} />}
      <details>
        <summary>
          {t.channelDetails}
          <span className="sr-only">: {name}</span>
        </summary>
        <form
          className="stack tight"
          key={`${channel.name}:${channel.team_id}:${channel.signature}`}
          onSubmit={(event) =>
            submit(event, (fields) =>
              send({
                action: 'channel',
                id: channel.id,
                name: fields.get('name'),
                team: fields.get('team') || null,
                ...(channel.kind === 'email' && { signature: fields.get('signature') }),
              }),
            )
          }
        >
          <div className="fields">
            <label>
              {t.channelName}
              <input name="name" required maxLength={100} dir="auto" defaultValue={name} />
            </label>
            {snapshot.teams.length > 0 && (
              <label>
                {t.channelTeam}
                <select name="team" defaultValue={channel.team_id ?? ''}>
                  <option value="">{t.noTeam}</option>
                  {snapshot.teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {channel.kind === 'email' && (
            <>
              <label>
                {t.mailSignature}
                <textarea
                  name="signature"
                  rows={3}
                  maxLength={1000}
                  dir="auto"
                  defaultValue={channel.signature ?? ''}
                  aria-describedby={`signature-${channel.id}`}
                />
              </label>
              <p className="small muted" id={`signature-${channel.id}`}>
                {t.mailSignatureHelp}
              </p>
            </>
          )}
          <div className="row">
            <button className="quiet" disabled={busy}>
              {t.saveChannel}
            </button>
            {channel.kind !== 'test' && (
              <button
                type="button"
                className="danger"
                disabled={busy}
                aria-label={`${t.removeChannel}: ${name}`}
                onClick={() =>
                  void ask({ title: name, detail: t.removeChannelConfirm, confirm: t.removeChannel }).then(
                    (agreed) => {
                      if (agreed) void run(() => send({ action: 'remove-channel', id: channel.id }));
                    },
                  )
                }
              >
                {t.removeChannel}
              </button>
            )}
          </div>
        </form>
      </details>
      {channel.kind === 'web' && channel.snippet && (
        <label>
          {t.webCode}
          <textarea
            readOnly
            dir="ltr"
            rows={5}
            value={channel.snippet}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
      {channel.kind === 'whatsapp' && <History channel={channel} />}
    </div>
  );
}

const day = 24 * 60 * 60 * 1000;

/** The provider accepts one request per number and only on the first day. */
function History({ channel }: { channel: ConnectedChannel }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  const { history } = channel;
  const values = { progress: count(history?.progress ?? 0), count: count(history?.messages ?? 0) };
  const failure = history?.failure && history.failure in t ? t[history.failure as Label] : t.unavailable;
  return (
    <details open={!!history}>
      <summary>{t.historyTitle}</summary>
      <div className="stack tight">
        {!history && <p>{t.historyHelp}</p>}
        {!history && Date.now() - Date.parse(channel.connected_at) >= day && (
          <p className="notice warning">{t.historyLate}</p>
        )}
        {!history && Date.now() - Date.parse(channel.connected_at) < day && (
          <form
            className="stack tight"
            onSubmit={(event) =>
              submit(event, () => send({ action: 'import-history', id: channel.id, agreed: true }))
            }
          >
            <label className="toggle">
              <input type="checkbox" required name="agreed" />
              {t.historyAgree}
            </label>
            <div>
              <button className="quiet" disabled={busy}>
                {t.historyStart}
              </button>
            </div>
          </form>
        )}
        {history && (
          <p role="status">
            {history.state === 'requested'
              ? t.historyRequested
              : history.state === 'running'
                ? fill(t.historyRunning, values)
                : history.state === 'done'
                  ? fill(t.historyDone, values)
                  : failure}
          </p>
        )}
        {history?.state === 'running' && (
          <progress max={100} value={history.progress} aria-label={t.historyTitle} />
        )}
      </div>
    </details>
  );
}

function Access({ access }: { access: ChannelAccess }) {
  const t = useText();
  const { snapshot, busy, submit } = useWorkspace();
  const send = useSend();
  const needed = permissions[access.kind];
  return (
    <details>
      <summary>{t.accessTitle}</summary>
      <div className="stack tight">
        {needed ? (
          <div className="stack tight">
            <p>{t.accessPermissions}</p>
            <ul className="tags" dir="ltr">
              {needed.map((permission) => (
                <li key={permission}>
                  <code>{permission}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p>{t.accessNoPermissions}</p>
        )}
        <form
          className="stack tight"
          key={JSON.stringify(access)}
          onSubmit={(event) =>
            submit(event, (fields) =>
              send({
                action: 'channel-access',
                kind: access.kind,
                owner: fields.get('owner') || null,
                approval: fields.get('approval') ?? access.approval,
                testAccount: fields.get('testAccount'),
              }),
            )
          }
        >
          <div className="fields">
            <label>
              {t.accessOwner}
              <select name="owner" defaultValue={access.owner ?? ''}>
                <option value="">{t.accessNobody}</option>
                {snapshot.staff.map((person) => (
                  <option key={person.user_id} value={person.user_id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
            {needed && (
              <label>
                {t.accessState}
                <select name="approval" defaultValue={access.approval}>
                  {Object.entries(approvals).map(([value, label]) => (
                    <option key={value} value={value}>
                      {t[label]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label>
            {t.accessTest}
            <input name="testAccount" dir="auto" maxLength={200} defaultValue={access.testAccount ?? ''} />
            <span className="hint">{t.accessTestHint}</span>
          </label>
          <div>
            <button className="quiet" disabled={busy}>
              {t.saveAccess}
            </button>
          </div>
        </form>
      </div>
    </details>
  );
}

type Field = {
  name: string;
  label: Label;
  type?: 'url' | 'email' | 'tel' | 'password' | 'number' | 'text';
  value?: string;
  pattern?: string;
  optional?: boolean;
};
const server = (side: string, port: string): Field[] => [
  { name: `${side}Host`, label: 'mailServer' },
  { name: `${side}Port`, label: 'mailPort', type: 'number', value: port },
  { name: `${side}User`, label: 'mailUser' },
  { name: `${side}Password`, label: 'mailPassword', type: 'password' },
];
type Form = { help?: Label; secrets?: boolean; groups: { title?: Label; fields: Field[] }[] };

/** Instagram and Messenger have no form: their provider must approve the app before a page can be linked. */
const forms: Partial<Record<ManagedKind, Form>> = {
  whatsapp: {
    help: 'whatsappHelp',
    secrets: true,
    groups: [
      {
        fields: [
          { name: 'phone', label: 'whatsappPhone', type: 'tel' },
          { name: 'phoneNumberId', label: 'whatsappNumberId', pattern: '\\s*\\d{5,30}\\s*' },
          { name: 'businessAccountId', label: 'whatsappAccountId', pattern: '\\s*\\d{5,30}\\s*' },
          { name: 'token', label: 'whatsappToken', type: 'password' },
          { name: 'appSecret', label: 'whatsappSecret', type: 'password' },
        ],
      },
    ],
  },
  web: {
    groups: [
      {
        fields: [
          { name: 'site', label: 'siteAddress', type: 'url', value: 'https://' },
          { name: 'greeting', label: 'siteGreeting', optional: true },
        ],
      },
    ],
  },
  email: {
    help: 'mailHelp',
    secrets: true,
    groups: [
      { fields: [{ name: 'address', label: 'mailAddress', type: 'email' }] },
      { title: 'mailIncoming', fields: server('incoming', '993') },
      { title: 'mailOutgoing', fields: server('outgoing', '587') },
    ],
  },
  telegram: {
    help: 'telegramHelp',
    secrets: true,
    groups: [{ fields: [{ name: 'token', label: 'telegramToken', type: 'password' }] }],
  },
};

function ConnectForm({ kind }: { kind: ManagedKind }) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, submit } = useWorkspace();
  const send = useSend();
  const form = forms[kind]!;
  const [name, setName] = useState('');

  function details(fields: FormData) {
    const value = (key: string) => String(fields.get(key) ?? '');
    const mail = (side: string) => ({
      host: value(`${side}Host`),
      port: Number(value(`${side}Port`)),
      user: value(`${side}User`),
      password: value(`${side}Password`),
    });
    if (kind === 'email')
      return { address: value('address'), incoming: mail('incoming'), outgoing: mail('outgoing') };
    const names = form.groups.flatMap((group) => group.fields.map((field) => field.name));
    return Object.fromEntries(names.map((key) => [key, value(key)]));
  }

  return (
    <form
      className="stack"
      autoComplete="off"
      lang={locale}
      onSubmit={(event) =>
        submit(event, (fields) =>
          send({ action: `connect-${kind}`, name: name.trim() || t[kinds[kind]], ...details(fields) }),
        )
      }
    >
      {form.help && <p className="muted">{t[form.help]}</p>}
      <label>
        {t.channelName}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={100}
          dir="auto"
          placeholder={t[kinds[kind]]}
        />
      </label>
      {form.groups.map(({ title, fields }) => {
        const inputs = (
          <div className="fields">
            {fields.map((field) => (
              <label key={field.name}>
                {t[field.label]}
                <input
                  name={field.name}
                  type={field.type ?? 'text'}
                  required={!field.optional}
                  pattern={field.pattern}
                  defaultValue={field.value}
                  dir={field.optional ? 'auto' : 'ltr'}
                  autoComplete={field.type === 'password' ? 'new-password' : 'off'}
                  {...(field.type === 'number' && { min: 1, max: 65535 })}
                />
              </label>
            ))}
          </div>
        );
        return title ? (
          <fieldset key={title} className="stack tight">
            <legend>{t[title]}</legend>
            {inputs}
          </fieldset>
        ) : (
          <div key={fields[0].name}>{inputs}</div>
        );
      })}
      {form.secrets && <p className="small muted">{t.secretsHelp}</p>}
      <div>
        <button className="primary" disabled={busy}>
          {fill(t.connectChannel, { channel: t[kinds[kind]] })}
        </button>
      </div>
    </form>
  );
}
