'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { here } from './install';
import { usePreferences, useText } from './preferences';
import { useSession, useWorkspace } from './session';

/** `needsHome` is an iPhone or iPad that shows this page in a browser and not from the Home Screen. */
type DeviceState = 'checking' | 'noServer' | 'unsupported' | 'needsHome' | 'blocked' | 'off' | 'on';
type Device = {
  state: DeviceState;
  /** Goes up when the list of devices on the server changed. */
  changes: number;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
};
const DeviceContext = createContext<Device | null>(null);
export function useDevice() {
  const device = useContext(DeviceContext);
  if (!device) throw new Error('The device is missing');
  return device;
}

/** Null where a browser has no service worker, or was told not to use one. */
const worker = async () =>
  (await navigator.serviceWorker?.register('/sw.js', { updateViaCache: 'none' }).catch(() => null)) ?? null;
const subscription = async () =>
  (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription()) ?? null;

const bytesOf = (key: string) =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (sign) => sign.charCodeAt(0));
const madeWith = ({ options }: PushSubscription, key: string) => {
  const kept = options.applicationServerKey && new Uint8Array(options.applicationServerKey);
  const wanted = bytesOf(key);
  return !!kept && kept.length === wanted.length && wanted.every((byte, index) => byte === kept[index]);
};

async function look(key: string | null): Promise<DeviceState> {
  if (!key) return 'noServer';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    const { apple, installed, inside } = here();
    return apple && !installed && !inside ? 'needsHome' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off';
}

/** Leaves nothing behind for the next person who uses this browser. */
async function endHere() {
  await (await subscription())?.unsubscribe();
  const shown = await (await navigator.serviceWorker?.getRegistration())?.getNotifications?.();
  for (const one of shown ?? []) one.close();
}

export function DeviceProvider({ children }: { children: ReactNode }) {
  const { flags, snapshot, post } = useSession();
  const { locale } = usePreferences();
  const router = useRouter();
  const [state, setState] = useState<DeviceState>('checking');
  const [changes, setChanges] = useState(0);
  const { push: key } = flags;
  const viewer = snapshot?.viewer;

  const check = useCallback(async () => setState(await look(key).catch(() => 'unsupported' as const)), [key]);
  const settle = useCallback(async () => {
    await check();
    setChanges((count) => count + 1);
  }, [check]);

  useEffect(() => {
    if (!viewer) return;
    void (async () => {
      await worker();
      const kept = await subscription();
      if (kept) {
        const known =
          !!key &&
          madeWith(kept, key) &&
          (await post('/api/devices', { action: 'seen', endpoint: kept.endpoint, locale })).known;
        // Ended elsewhere, or somebody else's. This person decides again with a press.
        if (!known) await kept.unsubscribe();
      }
    })()
      .catch(() => {
        // Without an answer nothing is taken away. The next visit asks again.
      })
      .then(settle);
  }, [viewer, key, locale, post, settle]);

  // A person who comes back from the phone's settings sees what they changed there.
  useEffect(() => {
    if (!viewer) return;
    const back = () => void (document.visibilityState === 'visible' && check());
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [viewer, check]);

  // A pressed notification asks the open app to change page. It must work before signing in too.
  useEffect(() => {
    const hear = ({ data, ports }: MessageEvent) => {
      if (typeof data?.open !== 'string' || !data.open.startsWith('/')) return;
      ports[0]?.postMessage(true);
      router.push(data.open);
    };
    navigator.serviceWorker?.addEventListener('message', hear);
    navigator.serviceWorker?.startMessages();
    return () => navigator.serviceWorker?.removeEventListener('message', hear);
  }, [router]);

  const turnOn = useCallback(async () => {
    if (!key || (await Notification.requestPermission()) !== 'granted') return check();
    try {
      if (!(await worker())) throw new Error('unavailable');
      const { pushManager } = await navigator.serviceWorker.ready;
      const before = await pushManager.getSubscription();
      if (before && !madeWith(before, key)) await before.unsubscribe();
      const address = await pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: bytesOf(key),
      });
      await post('/api/devices', { action: 'on', address: address.toJSON(), locale });
    } catch {
      await endHere().catch(() => {});
      throw new Error('deviceFailed');
    } finally {
      await settle();
    }
  }, [key, check, locale, post, settle]);

  const turnOff = useCallback(async () => {
    const kept = await subscription();
    if (kept) await post('/api/devices', { action: 'off', endpoint: kept.endpoint });
    await endHere();
    await settle();
  }, [post, settle]);

  return <DeviceContext value={{ state, changes, turnOn, turnOff }}>{children}</DeviceContext>;
}

export function useSignOut() {
  const { post, forget } = useSession();
  return async () => {
    // The server forgets this device with the sign-in it belongs to.
    await post('/api/auth/sign-out', {});
    await endHere().catch(() => {});
    forget();
  };
}

/** What is ever sent to this person: about chats where they answer some, and about trouble to who runs the service. */
export function useTold() {
  const { flags, snapshot } = useSession();
  const chats = !!snapshot?.workspaces.some(({ role }) => role !== 'finance' && role !== 'support');
  // At a client's own address nothing of the service behind it shows.
  return { chats, told: chats || (!!snapshot?.rights.operator && !flags.place) };
}

/** Takes a notification off the phone once its chat was opened in the app. */
export function useClearRead() {
  const { active, snapshot } = useWorkspace();
  const { state } = useDevice();
  const { notices } = snapshot;
  useEffect(() => {
    if (state !== 'on' || document.visibilityState !== 'visible') return;
    void (async () => {
      const waiting = new Set(notices.map(({ conversation }) => conversation));
      const shown = await (await navigator.serviceWorker.getRegistration())?.getNotifications?.();
      for (const one of shown ?? []) {
        const url = new URL(one.data?.url ?? '/', location.origin);
        const ours = url.searchParams.get('workspace') === active.id && url.pathname === `/inbox/${one.tag}`;
        if (ours && !waiting.has(one.tag)) one.close();
      }
    })().catch(() => {
      // A notification that stays a little longer does no harm.
    });
  }, [state, notices, active.id]);
}

/** Says that this device stays silent. Everything still shows inside the app. */
export function SilentDevice() {
  const t = useText();
  const { state } = useDevice();
  const { told } = useTold();
  if (!told || !['off', 'blocked', 'needsHome', 'unsupported'].includes(state)) return null;
  return (
    <p className="silent-device small muted">
      {state === 'blocked' ? t.deviceBlocked : t.deviceOff}{' '}
      <Link className="line-link" href="/settings/device">
        {t.thisDevice}
      </Link>
    </p>
  );
}
