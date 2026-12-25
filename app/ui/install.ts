import { useSyncExternalStore } from 'react';

/** What Chrome hands over so that a button of ours can offer to install the app. */
type InstallOffer = Event & { prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }> };
declare global {
  interface Window {
    crmInstall?: InstallOffer;
  }
}
const changed = 'crm:install';

/** The browser makes its offer before the page is ready, so `instrumentation-client.ts` listens from the start. */
export function keepInstallOffer() {
  const keep = (offer?: InstallOffer) => {
    window.crmInstall = offer;
    window.dispatchEvent(new Event(changed));
  };
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    keep(event as InstallOffer);
  });
  window.addEventListener('appinstalled', () => keep());
}

/** A function that opens the browser's own question, while there is one. It works once. */
export function useInstall() {
  const offer = useSyncExternalStore(
    (tell) => {
      window.addEventListener(changed, tell);
      return () => window.removeEventListener(changed, tell);
    },
    () => window.crmInstall,
    () => undefined,
  );
  return (
    offer &&
    (async () => {
      await offer.prompt();
      window.crmInstall = undefined;
      window.dispatchEvent(new Event(changed));
    })
  );
}

/** Which device and browser this is, for steps that match what is on the screen. Only for use in a browser. */
export function here() {
  const agent = navigator.userAgent;
  const is = (pattern: RegExp) => pattern.test(agent);
  // An iPad says it is a Mac, but a Mac has no touch screen.
  const apple = is(/iPhone|iPad|iPod/) || (is(/Macintosh/) && navigator.maxTouchPoints > 1);
  return {
    apple,
    android: is(/Android/),
    installed:
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone === true,
    /** A page opened inside a chat or social app, which can neither install nor notify. */
    inside: is(/FBAN|FBAV|Instagram|; wv\)/),
    browser: is(/SamsungBrowser/)
      ? 'samsung'
      : is(/FxiOS|Firefox/)
        ? 'firefox'
        : is(/Edg/)
          ? 'edge'
          : is(/CriOS|Chrome/)
            ? 'chrome'
            : 'safari',
  } as const;
}
export type Here = ReturnType<typeof here>;
