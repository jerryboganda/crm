/*
 * Shows notifications and opens the right page when one is pressed. It keeps no page and no answer of the server, so a
 * new version shows at once and nothing about a customer stays on the device.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Several messages in a minute ring once. Later ones only change what is shown. */
const ringsAgain = 60_000;

self.addEventListener('push', (event) => event.waitUntil(show(event.data)));
async function show(data) {
  let told = {};
  try {
    told = data.json();
  } catch {}
  const { title = self.location.host, body = '', tag, url = '/today', lang, dir } = told;
  const before = tag ? await self.registration.getNotifications({ tag }) : [];
  const rang = Math.max(0, ...before.map((one) => one.data?.rang ?? 0));
  const quiet = Date.now() - rang < ringsAgain;
  await self.registration.showNotification(title, {
    body,
    tag,
    lang,
    dir,
    icon: '/icons/app-192.png',
    badge: '/icons/badge-96.png',
    renotify: !!tag && !quiet,
    data: { url, rang: quiet ? rang : Date.now() },
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(go(event.notification.data?.url));
});
async function go(address = '/today') {
  const url = new URL(address, self.location.origin);
  if (url.origin !== self.location.origin) return;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // A customer's payment page is not the app, so it stays as it is.
  const open = windows.filter((one) => !/^\/(pay|connect)\//.test(new URL(one.url).pathname));
  const page = open.find(({ focused }) => focused) ?? open[0];
  if (page) {
    const shown = await page.focus().catch(() => page);
    if ((await asked(shown, url)) || (await shown.navigate(url.href).catch(() => null))) return;
  }
  await self.clients.openWindow(url.href);
}
/** An open app changes page by itself, which keeps what was being written. False when it does not answer. */
const asked = (page, url) =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => resolve(true);
    setTimeout(() => resolve(false), 1500);
    page.postMessage({ open: url.pathname + url.search }, [port2]);
  });

/** Some browsers change a device's address from time to time and tell only this file. */
self.addEventListener('pushsubscriptionchange', (event) => event.waitUntil(renew(event)));
async function renew({ oldSubscription: old, newSubscription }) {
  if (!old) return;
  const now = newSubscription ?? (await self.registration.pushManager.subscribe(old.options));
  await fetch('/api/devices', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'moved', from: old.endpoint, address: now }),
  });
}

/** Pages always come from the server. Without a connection the installed app says so instead of showing nothing. */
self.addEventListener('fetch', (event) => {
  const { mode, url } = event.request;
  if (mode === 'navigate' && !new URL(url).pathname.startsWith('/api/'))
    event.respondWith(fetch(event.request).catch(offline));
});
const offline = () =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>No connection · لا يوجد اتصال</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 24px; padding: 24px;
  font: 1.125rem/1.6 'Segoe UI', Tahoma, sans-serif; color: #f1edfb; background: #1c1438 }
h1 { font-size: 1.5rem; margin: 0 } p { margin: 4px 0 }
a { color: #170c38; background: #b49bff; padding: 12px 20px; border-radius: 10px; text-align: center }
</style>
<div><h1>There is no connection</h1><p>Check the internet, then try again.</p></div>
<div lang="ar" dir="rtl"><h1>لا يوجد اتصال</h1><p>تحقق من الإنترنت ثم حاول مرة أخرى.</p></div>
<a href="">Try again · <span lang="ar">حاول مرة أخرى</span></a></html>`,
    {
      status: 503,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      },
    },
  );
