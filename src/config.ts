import { createECDH } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { poolSizes, postgresUrl } from './postgres.ts';
import { parseVaultKeys } from './vault-keys.ts';

type Env = Record<string, string | undefined>;

export const isProduction = () => process.env.NODE_ENV === 'production';
/** Off where the owner of the installation chose to keep no backups. */
export const backupsOn = () => process.env.CRM_BACKUPS !== 'off';

/** Without a mail account, owners and the operator hand over links themselves. */
export const sendsMail = () =>
  !!(isProduction() ? process.env.CRM_SMTP_URL : process.env.CRM_LOCAL_AUTH_MAIL_DIR);

/** Real accounts use an authenticator. The local demo has none. */
export const verifiesAccounts = () => isProduction() || sendsMail() || process.env.CRM_LOCAL_AUTH === 'links';
export const linksOnly = () => verifiesAccounts() && !sendsMail();

/** A stranger's address can be checked only by mail, so open registration needs it. */
export const signupOpen = () =>
  isProduction() ? process.env.CRM_SIGNUP === 'open' && sendsMail() : !linksOnly();

export function mailUrl(value: string) {
  const url = new URL(value);
  if (!['smtp:', 'smtps:'].includes(url.protocol) || !url.hostname || url.search || url.hash)
    throw new Error('CRM_SMTP_URL must be an smtp: or smtps: address without options');
  return url;
}

function serviceUrl(name: string, value: string) {
  const url = new URL(value);
  // A single-label host is a container on the private network, where the service has no certificate.
  const internal = url.hostname === '127.0.0.1' || /^[a-z][a-z0-9-]*$/.test(url.hostname);
  if (
    url.href !== `${url.origin}/` ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && internal && url.port))
  )
    throw new Error(`${name} must be a bare https origin or a private container address`);
  return url.origin;
}

export const storageUrl = (value: string) => serviceUrl('CRM_S3_ENDPOINT', value);

/** The platform token can reach every client account, so only the worker may use it. */
export function chatwootPlatform(env: Env = process.env) {
  const { CRM_CHATWOOT_URL: url, CRM_CHATWOOT_PLATFORM_TOKEN: token } = env;
  if (!url && !token) return null;
  if (!url || !token) throw new Error('Set both CRM_CHATWOOT_URL and CRM_CHATWOOT_PLATFORM_TOKEN');
  return { url: serviceUrl('CRM_CHATWOOT_URL', url), token };
}
/** Where Meta and other outside services reach the message server. The app itself may use a private address. */
export function chatwootPublic(env: Env = process.env) {
  const platform = chatwootPlatform(env);
  const url = env.CRM_CHATWOOT_PUBLIC_URL
    ? serviceUrl('CRM_CHATWOOT_PUBLIC_URL', env.CRM_CHATWOOT_PUBLIC_URL)
    : platform?.url;
  if (platform && env.NODE_ENV === 'production' && !url?.startsWith('https:'))
    throw new Error('CRM_CHATWOOT_PUBLIC_URL must be an https origin');
  return url;
}
export const graphVersion = 'v24.0';
/** Meta's API. Development may point it at a stand-in on this computer. */
export function metaGraph(env: Env = process.env) {
  const own = env.CRM_META_GRAPH_URL;
  if (own && env.NODE_ENV !== 'production' && new URL(own).hostname === '127.0.0.1') return own;
  return `https://graph.facebook.com/${graphVersion}`;
}
/** Meta lets a person answer Messenger and Instagram for seven days, once it has approved the app for that. */
export const humanAgent = (env: Env = process.env) => env.CRM_META_HUMAN_AGENT === 'on';
/** Telegram's API. Development may point it at a stand-in on this computer. */
export function telegramApi(env: Env = process.env) {
  const own = env.CRM_TELEGRAM_API;
  if (own && env.NODE_ENV !== 'production' && new URL(own).hostname === '127.0.0.1') return own;
  return 'https://api.telegram.org';
}
export function allowsMeta(workspace: unknown) {
  const target = process.env.CRM_META_WORKSPACE_ID;
  return !target || (typeof workspace === 'string' && workspace === target);
}

/** Lets a client connect a number by signing in with Meta. The message server holds the same app and secret. */
export function metaSignIn(env: Env = process.env) {
  const { CRM_META_APP_ID: app, CRM_META_CONFIG_ID: config, CRM_META_APP_SECRET: secret } = env;
  if (!app && !config) return null;
  if (!app || !config || !secret || !/^\d{5,30}$/.test(app) || !/^\d{5,30}$/.test(config))
    throw new Error('Set CRM_META_APP_ID, CRM_META_CONFIG_ID and CRM_META_APP_SECRET together');
  return { app, config };
}
/** Lets a client connect a Page and its Instagram account with the same app. Meta wants a login setting of its own for it. */
export function pagesSignIn(env: Env = process.env) {
  const config = env.CRM_META_PAGES_CONFIG_ID;
  if (!config) return null;
  const meta = metaSignIn(env);
  if (!meta || !/^\d{5,30}$/.test(config))
    throw new Error(
      'CRM_META_PAGES_CONFIG_ID needs CRM_META_APP_ID, CRM_META_CONFIG_ID and CRM_META_APP_SECRET',
    );
  return { app: meta.app, config };
}
/** What businesses pay for this service. A test key outside production, so that no trial run can charge a card. */
export function stripeSettings(env: Env = process.env) {
  const { CRM_STRIPE_SECRET_KEY: key, CRM_STRIPE_WEBHOOK_SECRET: secret, CRM_STRIPE_API: api } = env;
  if (!key && !secret) return null;
  if (!key || !secret) throw new Error('Set both CRM_STRIPE_SECRET_KEY and CRM_STRIPE_WEBHOOK_SECRET');
  const [, mode] = key.match(/^(?:sk|rk)_(live|test)_\w+$/) ?? [];
  if (!mode || !secret.startsWith('whsec_'))
    throw new Error('The Stripe settings are not a key and a secret');
  const local = env.NODE_ENV !== 'production';
  if (local && mode === 'live') throw new Error('A live Stripe key works only in production');
  return {
    key,
    secret,
    live: mode === 'live',
    api: local && api && new URL(api).hostname === '127.0.0.1' ? api : undefined,
  };
}
/** Signs what goes to phones. Each phone remembers the public half, so another pair turns every phone off. */
export function pushKeys(env: Env = process.env) {
  const { CRM_VAPID_PUBLIC_KEY: publicKey, CRM_VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey && !privateKey) return null;
  const pair = createECDH('prime256v1');
  if (privateKey && /^[\w-]{43}$/.test(privateKey)) pair.setPrivateKey(privateKey, 'base64url');
  if (!publicKey || !privateKey || pair.getPublicKey('base64url') !== publicKey)
    throw new Error('Set CRM_VAPID_PUBLIC_KEY and CRM_VAPID_PRIVATE_KEY to one pair');
  return { publicKey, privateKey };
}

export const chatwootServer = () => {
  const platform = chatwootPlatform();
  if (!platform) throw new Error('The message service is not configured');
  return platform.url;
};

const bareHost = (name: string, value: string) => {
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(value))
    throw new Error(`${name} must be a host name`);
  return value;
};

/**
 * `parent` holds one subdomain for each client and needs a wildcard certificate. `target` is where a client points
 * its own domain. Each part stays off until its setting names an address that really serves this app.
 */
export function clientHosts(env: Env = process.env) {
  const { CRM_CLIENT_DOMAIN: parent, CRM_DOMAIN_TARGET: target } = env;
  if (!parent && !target) return null;
  return {
    parent: parent ? bareHost('CRM_CLIENT_DOMAIN', parent) : undefined,
    target: target ? bareHost('CRM_DOMAIN_TARGET', target) : undefined,
  };
}

export function proxyList(value = '') {
  const list = new BlockList();
  for (const entry of value.split(',').map((part) => part.trim())) {
    if (!entry) continue;
    const [address, prefix, extra] = entry.split('/');
    const version = isIP(address);
    const bits = prefix === undefined ? (version === 6 ? 128 : 32) : Number(prefix);
    if (
      !version ||
      extra !== undefined ||
      !Number.isInteger(bits) ||
      bits < 8 ||
      bits > (version === 6 ? 128 : 32)
    )
      throw new Error('CRM_TRUSTED_PROXIES must list addresses or CIDR ranges of /8 or narrower');
    list.addSubnet(address, bits, version === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

/** Reports every problem at once, by name only, so a failed start never prints a secret. */
export function productionProblems(env: Env) {
  const problems: string[] = [];
  const check = (name: string, valid: (value: string) => unknown) => {
    try {
      if (env[name] && valid(env[name]) !== false) return;
    } catch {}
    problems.push(name);
  };
  check('APP_ORIGIN', (value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  });
  check('AUTH_SECRET', (value) => value.length >= 32);
  check('CRM_DATABASE_URL', postgresUrl);
  check('CRM_AUTH_DATABASE_URL', (value) => postgresUrl(value) && value !== env.CRM_DATABASE_URL);
  check('CRM_CREDENTIAL_KEYS', parseVaultKeys);
  if (env.CRM_SMTP_URL || env.CRM_MAIL_FROM) {
    check('CRM_SMTP_URL', mailUrl);
    check('CRM_MAIL_FROM', (value) => /^[^\r\n]*[^\s@<>]+@[^\s@<>]+>?$/.test(value));
  } else if (env.CRM_SIGNUP === 'open') problems.push('CRM_SIGNUP (needs CRM_SMTP_URL)');
  check('CRM_S3_ENDPOINT', storageUrl);
  for (const name of ['CRM_S3_BUCKET', 'CRM_S3_ACCESS_KEY', 'CRM_S3_SECRET_KEY']) check(name, Boolean);
  check('CRM_TRUSTED_PROXIES', proxyList);
  try {
    poolSizes(env);
  } catch (error) {
    problems.push((error as Error).message.split(' ')[0]);
  }
  try {
    chatwootPlatform(env);
  } catch {
    problems.push('CRM_CHATWOOT_URL and CRM_CHATWOOT_PLATFORM_TOKEN');
  }
  try {
    if (!problems.includes('CRM_CHATWOOT_URL and CRM_CHATWOOT_PLATFORM_TOKEN'))
      chatwootPublic({ ...env, NODE_ENV: 'production' });
  } catch {
    problems.push('CRM_CHATWOOT_PUBLIC_URL');
  }
  try {
    stripeSettings(env);
  } catch {
    problems.push('CRM_STRIPE_SECRET_KEY and CRM_STRIPE_WEBHOOK_SECRET');
  }
  try {
    metaSignIn(env);
  } catch {
    problems.push('CRM_META_APP_ID, CRM_META_CONFIG_ID and CRM_META_APP_SECRET');
  }
  try {
    pagesSignIn(env);
  } catch {
    problems.push('CRM_META_PAGES_CONFIG_ID');
  }
  try {
    pushKeys(env);
  } catch {
    problems.push('CRM_VAPID_PUBLIC_KEY and CRM_VAPID_PRIVATE_KEY');
  }
  try {
    clientHosts(env);
  } catch (error) {
    problems.push((error as Error).message.split(' ')[0]);
  }
  if (env.CRM_ENVIRONMENT && !['production', 'staging'].includes(env.CRM_ENVIRONMENT))
    problems.push('CRM_ENVIRONMENT');
  for (const name of ['CRM_LOCAL_AUTH_MAIL_DIR', 'CRM_LOCAL_AUTH', 'STARTUP_DB'])
    if (env[name]) problems.push(`${name} (remove)`);
  return problems;
}
