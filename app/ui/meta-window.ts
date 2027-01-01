import type { ChannelSettings } from '../../src/channel-settings';

type Facebook = {
  init(options: object): void;
  login(
    done: (answer: { authResponse?: { code?: string; accessToken?: string } | null }) => void,
    options: object,
  ): void;
};
declare global {
  interface Window {
    FB?: Facebook;
    fbAsyncInit?: () => void;
  }
}

/** Both sign-in pages leave by a full page load, so Meta's script never stays beside customer data. */
export const channelsPage = '/settings/channels';
const uuid = /^[0-9a-f-]{36}$/;

/** The business and the channel this page was opened for. Null when the address is not one of ours. */
export function placeAsked() {
  const query = new URLSearchParams(window.location.search);
  const [workspace, channel] = [query.get('workspace') ?? '', query.get('channel')];
  return uuid.test(workspace) && (!channel || uuid.test(channel)) ? { workspace, channel } : null;
}

let facebook: Promise<void> | undefined;
/** The script loads a second one by itself, so only its own call says that it is ready. */
export function loadFacebook(app: string, version: string) {
  return (facebook ??= new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(reject, 20_000);
    window.fbAsyncInit = () => {
      window.clearTimeout(timer);
      window.FB!.init({ appId: app, version, cookie: false, xfbml: false, autoLogAppEvents: false });
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onerror = reject;
    document.head.append(script);
  }));
}

export async function channelsOf(workspace: string, action?: object): Promise<ChannelSettings> {
  const response = await fetch('/api/channels', {
    method: action ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-workspace': workspace },
    body: action && JSON.stringify(action),
    cache: 'no-store',
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 429 ? 'tooMany' : answer.error);
  return answer;
}
