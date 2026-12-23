import { lookup } from 'node:dns';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const inside = new BlockList();
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
])
  inside.addSubnet(range.split('/')[0], Number(range.split('/')[1]), 'ipv4');
const outside6 = new BlockList();
outside6.addSubnet('2000::', 3, 'ipv6');
for (const range of ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'])
  inside.addSubnet(range.split('/')[0], Number(range.split('/')[1]), 'ipv6');

export function isPublicAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return !inside.check(address, 'ipv4');
  return version === 6 && outside6.check(address, 'ipv6') && !inside.check(address, 'ipv6');
}

/** Checks the very address the socket will use, so a name cannot change its answer after the check. */
const publicLookup: LookupFunction = (hostname, options, done) =>
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    const blocked =
      !error && (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address)));
    if (error || blocked) return done(error ?? new Error('The address is not public'), '', 0);
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });

export class TooLarge extends Error {}

type Options = {
  /** One origin named in this server's own settings, which may be on the private network. */
  trusted?: string;
  /** The public name of the trusted origin. Its files are fetched without leaving the private network. */
  known?: string;
  maximum: number;
  timeout?: number;
};
type Outgoing = { method?: string; headers?: Record<string, string>; body?: string | Buffer };
type Answer = { status: number; location?: string; type?: string; retryAfter?: string; body: Buffer };

/** One exchange with an address that outside data supplied, without letting it reach anything on this network. */
export async function exchange(
  url: URL,
  { trusted, maximum }: Options,
  signal: AbortSignal,
  { method = 'GET', headers, body }: Outgoing = {},
) {
  const own = trusted !== undefined && url.origin === trusted;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!own && (url.protocol !== 'https:' || url.username || (isIP(host) && !isPublicAddress(host))))
    throw new Error('The address is not public');
  return new Promise<Answer>((resolve, reject) => {
    const open = url.protocol === 'https:' ? https : http;
    const options = { method, headers, signal, ...(own ? {} : { lookup: publicLookup }) };
    const call = open(url, options, (response) => {
      const { statusCode: status = 0 } = response;
      const { location, 'content-type': type, 'retry-after': retryAfter } = response.headers;
      if (status >= 300 && status < 400) {
        response.destroy();
        return resolve({ status, location, body: Buffer.alloc(0) });
      }
      const parts: Buffer[] = [];
      let size = 0;
      const over = () => {
        response.destroy();
        if (status === 200) reject(new TooLarge('The answer is too large'));
        else resolve({ status, body: Buffer.alloc(0) });
      };
      if (Number(response.headers['content-length']) > maximum) return over();
      response.on('data', (part: Buffer) => {
        size += part.byteLength;
        if (size > maximum) return over();
        parts.push(part);
      });
      response.on('end', () => resolve({ status, type, retryAfter, body: Buffer.concat(parts, size) }));
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('The answer stopped early')));
    });
    call.on('error', reject);
    call.end(body);
  });
}

export async function download(address: string, options: Options) {
  const signal = AbortSignal.timeout(options.timeout ?? 30_000);
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    if (options.trusted && url.origin === options.known)
      url = new URL(url.pathname + url.search, options.trusted);
    const { status, location, body } = await exchange(url, options, signal);
    if (status === 200) return body;
    if (!location || status < 300 || status > 399) throw new Error(`The file server answered ${status}`);
    url = new URL(location, url);
  }
  throw new Error('Too many redirects');
}

/** Sends one request and returns whatever came back. A redirect is not followed, because the request is signed. */
export const call = (address: string, outgoing: Outgoing, options: Options) =>
  exchange(new URL(address), options, AbortSignal.timeout(options.timeout ?? 10_000), outgoing);
