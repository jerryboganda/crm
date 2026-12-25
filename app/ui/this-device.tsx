'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Choices, Device } from '../../src/devices';
import { noticeGroups, type NoticeGroup } from '../../src/notice-kinds';
import type { en } from '../language';
import { useDevice, useTold } from './device';
import { Page } from './frame';
import { here, type Here, useInstall } from './install';
import { fill, useText } from './preferences';
import { useFormats, useSession, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Text = keyof typeof en;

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

function allowSteps({ apple, android, installed }: Here): Text[] {
  if (apple) return ['allowSettings', 'allowSwitch', 'allowReturn'];
  if (android && installed) return ['allowHold', 'allowPress', 'allowReturn'];
  return ['allowAddress', 'allowPermit', 'allowReturn'];
}

function Steps({ steps }: { steps: Text[] }) {
  const t = useText();
  if (steps.length === 1) return <p>{t[steps[0]] as string}</p>;
  return (
    <ol className="steps">
      {steps.map((step) => (
        <li key={step}>{t[step] as string}</li>
      ))}
    </ol>
  );
}

export function ThisDevice() {
  const t = useText();
  const { state } = useDevice();
  // Which browser this is can be asked only in the browser itself.
  const [place, setPlace] = useState<Here>();
  useEffect(() => setPlace(here()), []);
  return (
    <Page title={t.thisDevice} note={t.deviceHelp}>
      {!place || state === 'checking' ? (
        <ThreadLoader label={t.loading} />
      ) : (
        <>
          <Notifications place={place} />
          <Install place={place} />
          <Everywhere />
        </>
      )}
    </Page>
  );
}

function Notifications({ place }: { place: Here }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { state, turnOn, turnOff } = useDevice();
  const told = useTold();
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
    <section className="section">
      <h2>{t.deviceNotices}</h2>
      {!told && state !== 'noServer' ? (
        <p>{t.deviceNotForRole}</p>
      ) : (
        <>
          <p role="status">{t[words[state]]}</p>
          {state === 'on' || state === 'off' ? (
            <p className="muted small">{active.names_in_notices ? t.deviceSaysNames : t.deviceSays}</p>
          ) : (
            <p className="muted small">{t.deviceInside}</p>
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
  const { busy, run } = useWorkspace();
  const offer = useInstall();
  const phone = place.apple || place.android;
  return (
    <section className="section">
      <h2>{phone ? t.installTitle : t.installTitleDesktop}</h2>
      {place.installed ? (
        <p>{t.installDone}</p>
      ) : (
        <>
          <p className="muted">{t.installHelp}</p>
          {offer ? (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void run(offer)}>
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
function Everywhere() {
  const t = useText();
  const { flags } = useSession();
  const { changes } = useDevice();
  const told = useTold();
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
  if (failed)
    return (
      <section className="section" role="alert">
        <p>{t.deviceError}</p>
        <div>
          <button className="quiet" onClick={() => void load()}>
            {t.retry}
          </button>
        </div>
      </section>
    );
  if (!kept) return <ThreadLoader label={t.loading} />;
  return (
    <>
      <Kinds choices={kept.choices} onSaved={load} />
      <Devices devices={kept.devices} onChanged={load} />
    </>
  );
}

function Kinds({ choices, onSaved }: { choices: Choices; onSaved: () => Promise<void> }) {
  const t = useText();
  const { busy, submit, post, notify } = useWorkspace();
  const [quiet, setQuiet] = useState(!!choices.quiet);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <section className="section">
      <h2>{t.deviceKinds}</h2>
      <p className="muted">{t.deviceEverywhere}</p>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            await post('/api/devices', {
              action: 'choose',
              muted: Object.keys(noticeGroups).filter((group) => !fields.has(group)),
              quiet: quiet ? { from: fields.get('from'), until: fields.get('until'), timeZone: zone } : null,
            });
            await onSaved();
            notify('saved');
          })
        }
      >
        <div className="stack tight">
          {(Object.entries(noticeGroups) as [NoticeGroup, Text][]).map(([group, label]) => (
            <label className="toggle" key={group}>
              <input type="checkbox" name={group} defaultChecked={!choices.muted.includes(group)} />
              {t[label] as string}
            </label>
          ))}
        </div>
        <label className="toggle">
          <input type="checkbox" checked={quiet} onChange={(event) => setQuiet(event.target.checked)} />
          {t.quietHours}
        </label>
        {quiet && (
          <div role="group" aria-label={t.quietHours} className="stack tight">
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
            <p className="muted small">{fill(t.quietZone, { zone })}</p>
          </div>
        )}
        <div>
          <button className="primary" disabled={busy}>
            {t.saveChoices}
          </button>
        </div>
      </form>
    </section>
  );
}

function Devices({ devices, onChanged }: { devices: Kept['devices']; onChanged: () => Promise<void> }) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { turnOff } = useDevice();
  return (
    <section className="section">
      <h2>{t.yourDevices}</h2>
      <p className="muted">{devices.length ? t.yourDevicesHelp : t.yourDevicesNone}</p>
      {devices.length > 0 && (
        <ul className="lines">
          {devices.map(({ id, label, current, seen_at }) => (
            <li className="line line-wraps" key={id}>
              <span>
                <strong>
                  <bdi>{label}</bdi>
                </strong>
                <br />
                <span className="small muted">
                  {current ? t.thisDevice : fill(t.deviceSeen, { date: date(seen_at) })}
                </span>
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={fill(t.deviceRemove, { name: label })}
                onClick={() =>
                  void run(async () => {
                    if (current) await turnOff();
                    else {
                      await post('/api/devices', { action: 'remove', device: id });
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
