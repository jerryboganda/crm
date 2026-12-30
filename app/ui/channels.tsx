'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  ChannelAccess,
  ChannelSettings,
  ConnectedChannel,
  ManagedKind,
} from '../../src/channel-settings';
import type { ChannelKind } from '../../src/channels';
import type { en } from '../language';
import { ChannelSteps, TroubleContact } from './care';
import { CheckMark, LiveCheck, Unproven } from './channel-checks';
import { CopyButton } from './copy-field';
import { useRecord } from './data';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { NumberQuestion, planIn } from './number-plan';
import { fill, usePreferences, useText } from './preferences';
import { Removals } from './removals';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { State } from './toolbar';

type Label = keyof typeof en;

export const kinds: Record<ChannelKind, Label> = {
  whatsapp: 'kindWhatsapp',
  instagram: 'kindInstagram',
  messenger: 'kindMessenger',
  web: 'kindWeb',
  email: 'kindEmail',
  telegram: 'kindTelegram',
  sms: 'kindSms',
  tiktok: 'kindTiktok',
  test: 'kindTest',
};
/** Each beside its name. They are our own drawings, because a provider's mark is not ours to redraw. */
export const kindIcons: Record<ChannelKind, IconName> = {
  whatsapp: 'phone',
  instagram: 'image',
  messenger: 'chat',
  web: 'globe',
  email: 'mail',
  telegram: 'send',
  sms: 'mobile',
  tiktok: 'play',
  test: 'code',
};

/** Provider names for what an app must be granted. They are identifiers, so they stay in English. */
const permissions: Partial<Record<ManagedKind, string[]>> = {
  whatsapp: ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management'],
  instagram: [
    'instagram_basic',
    'instagram_manage_messages',
    'instagram_manage_comments',
    'pages_show_list',
    'pages_manage_metadata',
    'pages_read_engagement',
    'business_management',
  ],
  messenger: [
    'pages_messaging',
    'pages_show_list',
    'pages_manage_metadata',
    'pages_read_engagement',
    'pages_read_user_content',
    'pages_manage_engagement',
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

/** How a sign-in at Microsoft ended, as the address says on the way back. */
const microsoftEnds: Record<string, Label> = {
  connected: 'microsoftConnected',
  refused: 'microsoftRefused',
  noAccess: 'microsoftNoAccess',
  expired: 'microsoftExpired',
  full: 'microsoftFull',
  failed: 'microsoftFailed',
};

/** A mailbox at Microsoft 365 is connected by signing in there, with an app the company registered itself. */
function MicrosoftForm({ back, channel }: { back: string; channel?: ConnectedChannel }) {
  const t = useText();
  const { submit, post } = useWorkspace();
  const fields = [
    ['mailbox', t.microsoftMailbox, 'email', channel?.address],
    ['tenant', t.microsoftTenant, 'text', channel?.microsoft?.tenant],
    ['clientId', t.microsoftClientId, 'text', channel?.microsoft?.client_id],
    ['clientSecret', t.microsoftSecret, 'password', undefined],
  ] as const;
  return (
    <form
      className="stack"
      autoComplete="off"
      onSubmit={(event) =>
        submit(event, async (typed) => {
          const answer = await post(path, {
            action: 'connect-microsoft',
            ...Object.fromEntries(typed),
            name: String(typed.get('name') ?? '').trim() || channel?.name || t.microsoftLine,
          });
          location.assign(answer.signInAt);
        })
      }
    >
      <p className="muted">{t.microsoftHelp}</p>
      <div className="stack tight">
        <span className="small muted">{t.microsoftReturn}</span>
        <code className="breaks" dir="ltr">
          {back}
        </code>
        <div>
          <CopyButton value={back} name={t.microsoftReturn} look="quiet" />
        </div>
      </div>
      {!channel && (
        <label>
          {t.microsoftName}
          <input name="name" maxLength={80} dir="auto" placeholder={t.microsoftLine} />
        </label>
      )}
      <div className="fields">
        {fields.map(([name, label, type, value]) => (
          <label key={name}>
            {label}
            <input
              name={name}
              type={type}
              required
              dir="ltr"
              defaultValue={value ?? ''}
              autoComplete={type === 'password' ? 'new-password' : 'off'}
            />
          </label>
        ))}
      </div>
      <p className="small muted">{t.microsoftKept}</p>
      <div>
        <Save>{t.microsoftSignIn}</Save>
      </div>
    </form>
  );
}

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
  const { notify } = useWorkspace();
  useEffect(() => {
    const address = new URL(location.href);
    const end = microsoftEnds[address.searchParams.get('microsoft') ?? ''];
    if (!end) return;
    address.searchParams.delete('microsoft');
    history.replaceState(null, '', address);
    notify(end);
  }, [notify]);
  useEffect(() => {
    if (!importing) return;
    const timer = window.setInterval(retry, 5_000);
    return () => window.clearInterval(timer);
  }, [importing, retry]);

  // What a person already has stands first, and among that whatever needs a hand.
  const all = value?.access.map((access) => {
    const channels = value.channels.filter(({ kind }) => kind === access.kind);
    const pages =
      access.kind === 'instagram' ? value.channels.filter(({ kind }) => kind === 'messenger') : [];
    const used = [...channels, ...pages.filter(({ linked }) => linked)];
    return {
      access,
      channels,
      pages,
      ready: value.ready,
      signIn: value.ready ? (access.kind === 'whatsapp' ? value.signIn : value.pageSignIn) : null,
      back: value.microsoftReturn,
      none: !used.length,
      late: used.some(({ state }) => state === 'attention') ? 0 : 1,
    };
  });
  const own = all?.filter(({ none }) => !none).sort((a, b) => a.late - b.late) ?? [];
  const rest = all?.filter(({ none }) => none) ?? [];
  const others =
    value?.channels.filter(({ kind }) => !value.access.some((access) => access.kind === kind)) ?? [];
  const any = own.length + others.length > 0;
  return (
    <Page title={t.channelsTitle} note={t.channelsHelp}>
      {error && <LoadFault label={t.channelsError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      <Removals settings />
      {value && !value.ready && (
        <div className="panel fault is-wait">
          <Icon name="plug" />
          <p>{t.channelsAbsent}</p>
          <div className="stack tight">
            <Link className="button primary" href="/settings/connections">
              {t.connections}
            </Link>
          </div>
        </div>
      )}
      {any && (
        <div className="stack" role="group" aria-label={t.channelsWorking}>
          <h2 className="group-name">{t.channelsWorking}</h2>
          {own.map((one) => (
            <Kind key={one.access.kind} {...one} />
          ))}
          {others.map((channel) => (
            <section className="panel" key={channel.id} aria-label={channel.name ?? t[kinds[channel.kind]]}>
              <KindName kind={channel.kind} name={channel.name} />
              <Connected channel={channel} named />
            </section>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <div className="stack" role="group" aria-label={any ? t.channelsMore : t.channelsFirst}>
          <h2 className="group-name">{any ? t.channelsMore : t.channelsFirst}</h2>
          <div className="panel channel-rows">
            {rest.map((one) => (
              <Kind key={one.access.kind} {...one} first={!any} />
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}

/** `name` stands first where several lines are of one kind and only their names tell them apart. */
function KindName({ kind, name }: { kind: ChannelKind; name?: string | null }) {
  const t = useText();
  return (
    <div className="kind-name">
      <span className="sign" aria-hidden="true">
        <Icon name={kindIcons[kind]} />
      </span>
      {name ? (
        <div>
          <h3>
            <bdi>{name}</bdi>
          </h3>
          <span className="small muted">{t[kinds[kind]]}</span>
        </div>
      ) : (
        <h3>{t[kinds[kind]]}</h3>
      )}
    </div>
  );
}

type SignInKind = 'whatsapp' | 'messenger';
/** Instagram joins through the Page it is linked to, so both start at the same window. */
const signIns: Partial<Record<ManagedKind, SignInKind>> = {
  whatsapp: 'whatsapp',
  messenger: 'messenger',
  instagram: 'messenger',
};

function Kind({
  access,
  channels,
  pages,
  ready,
  signIn,
  none,
  first,
  back,
}: {
  back: string;
  access: ChannelAccess;
  channels: ConnectedChannel[];
  /** Facebook Pages, whose Instagram accounts are shown here. */
  pages: ConnectedChannel[];
  ready: boolean;
  signIn: string | null;
  /** Nothing of this kind is connected, so it is one line in the list of what can be added. */
  none: boolean;
  /** The business has no line at all yet. */
  first?: boolean;
}) {
  const t = useText();
  const { kind } = access;
  const label = t[kinds[kind]];
  const form = forms[kind];
  const linked = pages.filter((page) => page.linked);
  const door = signIns[kind];
  const missing =
    kind === 'instagram' &&
    pages
      .filter((page) => !page.linked)
      .map((page) => (
        <p key={page.id}>{fill(t.instagramMissing, { page: `\u2068${page.address ?? page.name}\u2069` })}</p>
      ));
  const connect = form && ready && (
    <Fold
      key={channels.length}
      icon="plus"
      label={signIn && kind === 'whatsapp' ? t.waKeys : fill(t.connectChannel, { channel: label })}
    >
      <ConnectForm kind={kind} />
    </Fold>
  );
  const microsoft = kind === 'email' && ready && (
    <Fold key={`microsoft:${channels.length}`} icon="plus" label={t.microsoftConnect}>
      <MicrosoftForm back={back} />
    </Fold>
  );
  if (none)
    return (
      <section className={`channel-row ${first && kind === 'whatsapp' ? 'is-first' : ''}`} aria-label={label}>
        <Icon name={kindIcons[kind]} />
        <div className="stack tight">
          <div className="channel-line">
            <h3>{label}</h3>
            {kind === 'tiktok' ? (
              <State>{t.tiktokOff}</State>
            ) : access.approval === 'submitted' ? (
              <State tone="wait">{t.channelWaiting}</State>
            ) : (
              <State>{t.channelNone}</State>
            )}
          </div>
          {kind === 'tiktok' && <Off access={access} />}
          {missing}
          {kind === 'instagram' && signIn && <p className="muted">{t.instagramHelp}</p>}
          {!form && !signIn && kind !== 'tiktok' && <p className="muted">{t.metaHelp}</p>}
          <div className="actions">
            {signIn && door && <SignInLink at={signIn} kind={door} first={first && kind === 'whatsapp'} />}
            {connect}
            {microsoft}
            <Access access={access} />
            {kind === 'whatsapp' && <PhoneStays />}
          </div>
        </div>
      </section>
    );
  return (
    <m.section
      className="panel"
      aria-label={label}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <KindName kind={kind} />
      {channels.map((channel) => (
        <Connected channel={channel} signIn={signIn} back={back} key={channel.id} />
      ))}
      {linked.map((page) => (
        <Linked page={page} key={page.id} />
      ))}
      {missing}
      <div className="actions channel-foot">
        {signIn && door && <SignInLink at={signIn} kind={door} />}
        {connect}
        {microsoft}
        <Access access={access} />
        {kind === 'whatsapp' && <PhoneStays />}
      </div>
    </m.section>
  );
}

function PhoneStays() {
  const t = useText();
  return (
    <Fold look="text" icon="phone" label={t.phoneStays}>
      <p>{t.phoneStaysList}</p>
    </Fold>
  );
}

/** Nothing to connect, why that is, and when somebody last looked. */
function Off({ access: { reason, checkedOn } }: { access: ChannelAccess }) {
  const t = useText();
  const { locale } = usePreferences();
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  return (
    <p className="muted">
      <bdi>{reason ?? t.tiktokWhy}</bdi>
      {checkedOn && (
        <>
          <br />
          <span className="small">{fill(t.tiktokChecked, { date: day.format(new Date(checkedOn)) })}</span>
        </>
      )}
    </p>
  );
}

/** The Instagram account that a Page brought along. It is proved apart from the Page. */
function Linked({ page }: { page: ConnectedChannel }) {
  const t = useText();
  const send = useSend();
  const attention = page.state === 'attention';
  const list = page.checks.find(({ surface }) => surface === 'instagram');
  return (
    <div className="stack tight channel-card">
      <CardHead attention={attention} list={list} name={page.linked_name && `@${page.linked_name}`} />
      <p className="small muted">
        {fill(t.instagramThrough, { page: `\u2068${page.address ?? page.name}\u2069` })}
        {list && (
          <>
            <br />
            <Unproven list={list} stopped={attention} />
          </>
        )}
      </p>
      {list && (
        <div className="folds">
          <LiveCheck channel={page} list={list} send={send} />
        </div>
      )}
    </div>
  );
}

/**
 * Whose line it is and whether it works. A line that is connected and that nobody has seen work gets no tick, so
 * the page never promises more than somebody checked.
 */
function CardHead({
  attention,
  list,
  name,
}: {
  attention: boolean;
  list?: ConnectedChannel['checks'][number];
  name: string | null;
}) {
  const t = useText();
  return (
    <div className="channel-line">
      {name && (
        <strong>
          <bdi>{name}</bdi>
        </strong>
      )}
      <m.span
        className="channel-states"
        key={String(attention)}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.16 }}
      >
        {attention ? (
          <State tone="bad">{t.channelAttention}</State>
        ) : (
          <State tone={list?.proven_at ? 'good' : 'off'} icon={list?.proven_at ? 'check' : 'plug'}>
            {t.channelConnected}
          </State>
        )}
        {list && <CheckMark list={list} />}
      </m.span>
    </div>
  );
}

/** A plain link, because the sign-in page needs its own security headers and those come with a full page load. */
function SignInLink({
  at,
  kind,
  channel,
  first,
}: {
  at: string;
  kind: SignInKind;
  channel?: string;
  first?: boolean;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const number = kind === 'whatsapp';
  if (window.location.origin !== at)
    return (
      <p>
        {number ? t.waElsewhere : t.pageElsewhere} <bdi>{new URL(at).host}</bdi>
      </p>
    );
  const query = new URLSearchParams({ workspace: active.id, ...(channel && { channel }) });
  return (
    <div>
      <a className={`button ${channel || first ? 'primary' : 'quiet'}`} href={`/connect/${kind}?${query}`}>
        {channel ? t.waRenew : number ? t.waConnect : t.pageConnect}
      </a>
    </div>
  );
}

function Connected({
  channel,
  signIn,
  back = '',
  named = false,
}: {
  channel: ConnectedChannel;
  signIn?: string | null;
  back?: string;
  /** The heading above already says the name. */
  named?: boolean;
}) {
  const t = useText();
  const { active, snapshot, busy, run, submit, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const send = useSend();
  const attention = channel.state === 'attention';
  const name = channel.name ?? t[kinds[channel.kind]];
  const list = channel.checks.find(({ surface }) => !surface);
  const door = channel.kind === 'whatsapp' || channel.kind === 'messenger' ? channel.kind : null;
  const quiet = channel.kind === 'messenger' && !channel.referrals;
  return (
    <div className="stack tight channel-card">
      <CardHead attention={attention} list={list} name={channel.address ?? (named ? null : channel.name)} />
      <p className={attention ? undefined : 'small muted'}>
        {channel.phone_off
          ? t.numberAway
          : attention
            ? t.channelReconnect
            : fill(t.channelSince, { time: date(channel.connected_at) })}{' '}
        {attention && <TroubleContact />}
        {list && (
          <>
            <br />
            <Unproven list={list} stopped={attention} />
          </>
        )}
      </p>
      {attention && !channel.phone_off && !channel.microsoft && <ChannelSteps />}
      {channel.microsoft && attention && (
        <>
          <p>{channel.microsoft.problem === 'access' ? t.microsoftNoRights : t.microsoftStopped}</p>
          <Fold icon="mail" label={t.microsoftAgain}>
            <MicrosoftForm back={back} channel={channel} />
          </Fold>
        </>
      )}
      {(attention || quiet) && signIn && door && (
        <>
          {quiet && !attention && <p>{t.pageQuiet}</p>}
          <SignInLink at={signIn} kind={door} channel={channel.id} />
        </>
      )}
      <div className="folds">
        {channel.kind === 'web' && channel.snippet && (
          // Once somebody has written through it, the code is on the site and is only in the way here.
          <details open={!list?.proven_at}>
            <summary>{t.channelCodeTitle}</summary>
            <div className="stack tight">
              <label>
                {t.webCode}
                <textarea
                  readOnly
                  dir="ltr"
                  rows={5}
                  className="code-field"
                  value={channel.snippet}
                  onFocus={(event) => event.target.select()}
                />
              </label>
              <div>
                <CopyButton value={channel.snippet} look="quiet" />
              </div>
            </div>
          </details>
        )}
        {list && <LiveCheck channel={channel} list={list} send={send} />}
        {channel.kind === 'whatsapp' && <NumberUse channel={channel} />}
        {channel.kind === 'whatsapp' && (
          <Fold icon="phone" label={t.calls}>
            <p className="small muted">{t.callHelp}</p>
            {channel.calls && <p>{t.callAreOn}</p>}
            <div>
              <button
                type="button"
                className={channel.calls ? 'quiet' : ''}
                disabled={busy}
                onClick={() =>
                  void run(() => send({ action: 'channel-calls', id: channel.id, on: !channel.calls }))
                }
              >
                {channel.calls ? t.callTurnOff : t.callTurnOn}
              </button>
            </div>
          </Fold>
        )}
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
            <div className="row row-apart">
              <Save className="quiet">{t.saveChannel}</Save>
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
          {channel.kind === 'web' && (
            <form
              className="stack tight"
              key={channel.greeting}
              onSubmit={(event) =>
                submit(event, (fields) =>
                  send({ action: 'channel-greeting', id: channel.id, greeting: fields.get('greeting') }),
                )
              }
            >
              <label>
                {t.siteGreeting}
                <input name="greeting" maxLength={200} dir="auto" defaultValue={channel.greeting ?? ''} />
              </label>
              <div>
                <Save className="quiet">{t.greetingSave}</Save>
              </div>
            </form>
          )}
        </details>
        {channel.kind === 'telegram' && <NewToken channel={channel} />}
        {channel.kind === 'whatsapp' && <History channel={channel} />}
      </div>
    </div>
  );
}

const uses = { stays: 'numberIsStays', moves: 'numberIsMoves', unused: 'numberIsUnused' } as const;

/** Whether the number goes on working on its phone, and who agreed when it does not. */
function NumberUse({ channel }: { channel: ConnectedChannel }) {
  const t = useText();
  const { active, submit } = useWorkspace();
  const send = useSend();
  const { date } = useFormats(active.time_zone);
  const { id, phone_use: use, move } = channel;
  return (
    <details>
      <summary>
        <span>
          {t.numberTitle}
          <span className="sr-only">: {channel.address}</span>
          <span className="fold-now">
            {t.numberNow} {t[use ? uses[use] : 'numberIsUnknown']}
            {move && (
              <>
                {'. '}
                {fill(t.numberAgreedBy, { name: `\u2068${move.approver}\u2069`, time: date(move.at) })}
              </>
            )}
          </span>
        </span>
      </summary>
      <form
        className="stack tight"
        key={use}
        onSubmit={(event) =>
          submit(event, (fields) => send({ action: 'channel-number', id, number: planIn(fields) }))
        }
      >
        <NumberQuestion now={use} />
        <div>
          <Save className="quiet">{t.numberSave}</Save>
        </div>
      </form>
    </details>
  );
}

function NewToken({ channel }: { channel: ConnectedChannel }) {
  const t = useText();
  const { submit } = useWorkspace();
  const send = useSend();
  return (
    <details>
      <summary>{t.telegramRenew}</summary>
      <form
        className="stack tight"
        autoComplete="off"
        onSubmit={(event) =>
          submit(event, (fields) =>
            send({
              action: 'connect-telegram',
              name: channel.name ?? t.kindTelegram,
              token: fields.get('token'),
              channel: channel.id,
            }),
          )
        }
      >
        <p className="muted">{t.telegramRenewHelp}</p>
        <label>
          {t.telegramToken}
          <input name="token" type="password" required dir="ltr" autoComplete="new-password" />
        </label>
        <div>
          <Save className="quiet">{t.telegramRenew}</Save>
        </div>
      </form>
    </details>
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
  const { snapshot, submit } = useWorkspace();
  const send = useSend();
  const needed = permissions[access.kind];
  return (
    <Fold look="text" icon="shield" label={t.accessTitle}>
      <div className="stack">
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
          access.kind !== 'tiktok' && <p>{t.accessNoPermissions}</p>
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
                ...(access.kind === 'tiktok' && { reason: fields.get('reason') }),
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
            {(needed || access.kind === 'tiktok') && (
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
          {access.kind === 'tiktok' && (
            <label>
              {t.accessReason}
              <textarea
                name="reason"
                rows={3}
                maxLength={500}
                dir="auto"
                defaultValue={access.reason ?? ''}
              />
              <span className="hint">{t.accessReasonHint}</span>
            </label>
          )}
          <div>
            <Save className="quiet">{t.saveAccess}</Save>
          </div>
        </form>
      </div>
    </Fold>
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

/** Instagram and Messenger have no form, because Meta gives their keys only to a sign-in. TikTok has nothing to open yet. */
const forms: Partial<Record<ManagedKind, Form>> = {
  whatsapp: {
    help: 'whatsappHelp',
    secrets: true,
    groups: [
      {
        title: 'waTheNumber',
        fields: [{ name: 'phone', label: 'whatsappPhone', type: 'tel' }],
      },
      {
        title: 'waTheIds',
        fields: [
          { name: 'phoneNumberId', label: 'whatsappNumberId', pattern: '\\s*\\d{5,30}\\s*' },
          { name: 'businessAccountId', label: 'whatsappAccountId', pattern: '\\s*\\d{5,30}\\s*' },
        ],
      },
      {
        title: 'waTheKeys',
        fields: [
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
  const { submit } = useWorkspace();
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
          send({
            action: `connect-${kind}`,
            name: name.trim() || t[kinds[kind]],
            ...details(fields),
            ...(kind === 'whatsapp' && { number: planIn(fields) }),
            ...(kind === 'telegram' && fields.has('takeOver') && { takeOver: true }),
          }),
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
      {kind === 'whatsapp' && <NumberQuestion />}
      {kind === 'telegram' && (
        <label className="toggle">
          <input type="checkbox" name="takeOver" />
          {t.telegramTakeOver}
        </label>
      )}
      {form.secrets && <p className="small muted">{t.secretsHelp}</p>}
      <div>
        <Save>{fill(t.connectChannel, { channel: t[kinds[kind]] })}</Save>
      </div>
    </form>
  );
}
