'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Choices, Device } from '../../src/devices';
import { noticeGroups, type NoticeGroup } from '../../src/notice-kinds';
import type { en } from '../language';
import { useDevice, useTold } from './device';
import { Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { here, type Here, useInstall } from './install';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, useText } from './preferences';
import { Save } from './save';
import { type Ready, useFormats, useSession, useWorkspace } from './session';
import { State } from './toolbar';

type Text = keyof typeof en;
/** The open business. The service console has none. */
type Business = { business?: Ready['active'] };
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function installSteps({ apple, android, inside, browser }: Here): Text[] {
  if (apple)
    return inside
      ? ['installSafari']
      : [
          browser === 'chrome'
            ? 'installShareAddress'
            : browser === 'safari'
              ? 'installShare'
              : 'installShareMenu',
          'installAddHome',
          'installAdd',
        ];
  if (android)
    return inside
      ? ['installChrome']
      : browser === 'samsung'
        ? ['installLines', 'installAddSamsung', 'installOpen']
        : ['installDots', 'installAddAndroid', 'installOpen'];
  if (browser === 'firefox') return ['installCannot'];
  return browser === 'safari' ? ['installDock', 'installOpen'] : ['installAddress', 'installConfirm'];
}

function allowSteps({ apple, android, installed, browser }: Here): Text[] {
  const safari = browser === 'safari';
  if (apple || (safari && installed)) return ['allowSettings', 'allowSwitch', 'allowReturn'];
  if (safari) return ['allowSafari', 'allowSafariSite', 'allowReturn'];
  if (installed)
    return android ? ['allowHold', 'allowPress', 'allowReturn'] : ['allowMenu', 'allowPermit', 'allowReturn'];
  return ['allowAddress', 'allowPermit', 'allowReturn'];
}

function Steps({ steps }: { steps: Text[] }) {
  const t = useText();
  if (steps.length === 1) return <p>{t[steps[0]] as string}</p>;
  return (
    <ol className="steps is-counted">
      {steps.map((step) => (
        <li key={step}>{t[step] as string}</li>
      ))}
    </ol>
  );
}

export function ThisDevice() {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <Page title={t.thisDevice} note={t.deviceHelp}>
      <DeviceSections business={active} />
    </Page>
  );
}

export function DeviceSections({ business }: Business) {
  const t = useText();
  const { state } = useDevice();
  // Which browser this is can be asked only in the browser itself.
  const [place, setPlace] = useState<Here>();
  useEffect(() => setPlace(here()), []);
  if (!place || state === 'checking') return <Skeleton rows={2} label={t.loading} />;
  return (
    <>
      <Notifications place={place} business={business} />
      <Install place={place} />
      <Everywhere business={business} />
    </>
  );
}

function Notifications({ place, business }: { place: Here } & Business) {
  const t = useText();
  const { busy, run } = useSession();
  const { state, turnOn, turnOff } = useDevice();
  const { told } = useTold();
  const words = {
    checking: 'loading',
    noServer: 'deviceNoServer',
    unsupported: 'deviceUnsupported',
    needsHome: 'deviceNeedsHome',
    blocked: 'deviceBlocked',
    off: 'deviceOff',
    on: 'deviceOn',
  } as const;
  return (
    <section className="panel stack">
      <PanelHead
        icon={state === 'on' ? 'check' : state === 'blocked' ? 'lock' : 'bell'}
        tone={state === 'on' ? 'good' : state === 'off' ? '' : 'signal'}
        title={t.deviceNotices}
      />
      {!told && state !== 'noServer' ? (
        <p>{t.deviceNotForRole}</p>
      ) : (
        <>
          <p role="status" className="device-state fades-in" key={state}>
            {t[words[state]]}
          </p>
          {state === 'on' || state === 'off' ? (
            <p className="muted small">
              {!business ? t.deviceSaysTrouble : business.names_in_notices ? t.deviceSaysNames : t.deviceSays}
            </p>
          ) : (
            <p className="muted small">{business ? t.deviceInside : t.deviceInsideConsole}</p>
          )}
          {state === 'blocked' && (
            <>
              <h3>{t.deviceAllow}</h3>
              <Steps steps={allowSteps(place)} />
            </>
          )}
          {state === 'off' && (
            <div>
              <button className="primary" disabled={busy} onClick={() => void run(turnOn)}>
                {t.deviceTurnOn}
              </button>
            </div>
          )}
          {state === 'on' && (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void run(turnOff)}>
                {t.deviceTurnOff}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Install({ place }: { place: Here }) {
  const t = useText();
  const { busy, run } = useSession();
  const offer = useInstall();
  const phone = place.apple || place.android;
  return (
    <section className="panel stack">
      <PanelHead
        icon={phone ? 'mobile' : 'download'}
        title={phone ? t.installTitle : t.installTitleDesktop}
      />
      {place.installed ? (
        <State tone="good">{t.installDone}</State>
      ) : (
        <>
          <p className="muted">{t.installHelp}</p>
          {offer ? (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void run(offer)}>
                <Icon name="download" size={20} />
                {t.installNow}
              </button>
            </div>
          ) : (
            <Steps steps={installSteps(place)} />
          )}
        </>
      )}
    </section>
  );
}

type Kept = { devices: (Omit<Device, 'seen_at'> & { seen_at: string })[]; choices: Choices };

/** What follows the person and not the device. */
function Everywhere({ business }: Business) {
  const t = useText();
  const { flags } = useSession();
  const { changes } = useDevice();
  const { told } = useTold();
  const [kept, setKept] = useState<Kept>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/devices', { cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      setKept(await response.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  const shown = !!flags.push && told;
  useEffect(() => void (shown && load()), [shown, changes, load]);

  if (!shown) return null;
  if (failed) return <LoadFault label={t.deviceError} onRetry={() => void load()} />;
  if (!kept) return <Skeleton rows={2} label={t.loading} />;
  return (
    <>
      <Kinds choices={kept.choices} onSaved={load} />
      <Devices devices={kept.devices} timeZone={business?.time_zone ?? zoneHere()} onChanged={load} />
    </>
  );
}

function Kinds({ choices, onSaved }: { choices: Choices; onSaved: () => Promise<void> }) {
  const t = useText();
  const { submit, post, notify } = useSession();
  const { chats } = useTold();
  const [quiet, setQuiet] = useState(!!choices.quiet);
  const zone = zoneHere();
  const chosen = choices.quiet?.timeZone ?? zone;
  // Someone who answers no chats hears only about trouble. What is not offered to them stays as it was.
  const offered = (group: string) => chats || group === 'trouble';
  return (
    <section className="panel stack">
      <div>
        <h2>{t.deviceKinds}</h2>
        <p className="small muted">{t.deviceEverywhere}</p>
      </div>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const [from, until] = [fields.get('from'), fields.get('until')];
            if (quiet && from === until) throw new Error('quietSame');
            await post('/api/devices', {
              action: 'choose',
              muted: (Object.keys(noticeGroups) as NoticeGroup[]).filter((group) =>
                offered(group) ? !fields.has(group) : choices.muted.includes(group),
              ),
              quiet: quiet ? { from, until, timeZone: zone } : null,
            });
            await onSaved();
            notify('saved');
          })
        }
      >
        <div className="stack tight">
          {(Object.entries(noticeGroups) as [NoticeGroup, Text][])
            .filter(([group]) => offered(group))
            .map(([group, label]) => (
              <label className="toggle" key={group}>
                <input type="checkbox" name={group} defaultChecked={!choices.muted.includes(group)} />
                {t[label] as string}
              </label>
            ))}
        </div>
        <label className="toggle is-switch">
          <input type="checkbox" checked={quiet} onChange={(event) => setQuiet(event.target.checked)} />
          {t.quietHours}
        </label>
        {quiet && (
          <div role="group" aria-label={t.quietHours} className="stack tight unfolds">
            <div className="fields">
              <label>
                {t.quietStart}
                <input
                  name="from"
                  type="time"
                  dir="ltr"
                  required
                  defaultValue={choices.quiet?.from ?? '22:00'}
                />
              </label>
              <label>
                {t.quietEnd}
                <input
                  name="until"
                  type="time"
                  dir="ltr"
                  required
                  defaultValue={choices.quiet?.until ?? '07:00'}
                />
              </label>
            </div>
            <p className="muted small">
              {fill(t.quietZone, { zone: chosen })}
              {chosen !== zone && <> {fill(t.quietZoneMoves, { zone })}</>}
            </p>
          </div>
        )}
        <div>
          <Save className="quiet">{t.saveChoices}</Save>
        </div>
      </form>
    </section>
  );
}

function Devices({
  devices,
  timeZone,
  onChanged,
}: {
  devices: Kept['devices'];
  timeZone: string;
  onChanged: () => Promise<void>;
}) {
  const t = useText();
  const { busy, run, post } = useSession();
  const { date } = useFormats(timeZone);
  const { turnOff } = useDevice();
  return (
    <section className="panel stack">
      <div>
        <h2>{t.yourDevices}</h2>
        <p className="small muted">{devices.length ? t.yourDevicesHelp : t.yourDevicesNone}</p>
      </div>
      {devices.length > 0 && (
        <ul className="lines">
          {devices.map(({ id, label, current, seen_at }) => (
            <li className="line line-wraps" key={id}>
              <span className="watched-name">
                <Icon name="device" />
                <span>
                  <strong>
                    <bdi>{label}</bdi>
                  </strong>
                  <br />
                  <span className="small muted">
                    {current ? t.thisDevice : fill(t.deviceSeen, { date: date(seen_at) })}
                  </span>
                </span>
              </span>
              <button
                className="text"
                disabled={busy}
                aria-label={fill(t.deviceRemove, { name: label })}
                onClick={() =>
                  void run(async () => {
                    try {
                      await post('/api/devices', { action: 'remove', device: id });
                      // The browser may have lost its address before. Its line goes either way.
                      if (current) await turnOff();
                    } finally {
                      await onChanged();
                    }
                  })
                }
              >
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
