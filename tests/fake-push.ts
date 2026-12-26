import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const derive = (secret: Buffer, salt: Buffer, about: Buffer | string, size: number) =>
  Buffer.from(hkdfSync('sha256', secret, salt, about, size));

export type Shown = {
  title: string;
  body: string;
  url: string;
  tag: string;
  lang: string;
  dir: string;
};
type Arrived = { phone: string; notice: Shown; headers: Record<string, string>; subject: string };

/** Stands in for the push service of a browser maker. It opens what it gets the way a browser would. */
export async function fakePush() {
  const phones = new Map<string, { name: string; secret: ReturnType<typeof createECDH>; auth: Buffer }>();
  const answers = new Map<string, number>();
  const arrived: Arrived[] = [];
  const faults: string[] = [];

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const phone = phones.get(request.url!);
    if (!phone) return void response.writeHead(404).end();
    const answer = answers.get(phone.name) ?? 201;
    if (answer !== 201) return void response.writeHead(answer).end('A reason with details');
    try {
      const headers = request.headers as Record<string, string>;
      const subject = signedBy(headers.authorization, origin());
      arrived.push({
        phone: phone.name,
        notice: JSON.parse(read(Buffer.concat(parts), phone)),
        headers,
        subject,
      });
      response.writeHead(201).end();
    } catch (error) {
      faults.push(String(error));
      response.writeHead(400).end();
    }
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** RFC 8291: only the holder of the browser's own key can read the words. */
  function read(body: Buffer, { secret, auth }: { secret: ReturnType<typeof createECDH>; auth: Buffer }) {
    const salt = body.subarray(0, 16);
    const sender = body.subarray(21, 21 + body[20]);
    const sealed = body.subarray(21 + body[20]);
    const about = Buffer.concat([Buffer.from('WebPush: info\0'), secret.getPublicKey(), sender]);
    const shared = derive(secret.computeSecret(sender), auth, about, 32);
    const key = derive(shared, salt, 'Content-Encoding: aes128gcm\0', 16);
    const nonce = derive(shared, salt, 'Content-Encoding: nonce\0', 12);
    const open = createDecipheriv('aes-128-gcm', key, nonce).setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
    return text.subarray(0, text.lastIndexOf(2)).toString('utf8');
  }

  /** RFC 8292: says who sent it, for this service only and not for long. */
  function signedBy(authorization = '', audience: string) {
    const [, token, key] = authorization.match(/^vapid t=([^,]+), ?k=(.+)$/) ?? [];
    const [head, claims, signature] = token.split('.');
    const point = Buffer.from(key, 'base64url');
    const signer = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    });
    if (
      !verify(
        'sha256',
        Buffer.from(`${head}.${claims}`),
        { key: signer, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      )
    )
      throw new Error('The sender did not sign this');
    const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8'));
    if (aud !== audience || exp * 1000 < Date.now()) throw new Error('This is meant for another service');
    return sub as string;
  }

  return {
    get url() {
      return origin();
    },
    arrived,
    faults,
    /** What one phone was given so far, oldest first. */
    on: (name: string) => arrived.filter(({ phone }) => phone === name).map(({ notice }) => notice),
    /** Makes the service answer this phone with another status, for example 410 when the app was removed. */
    answer: (name: string, status: number) => void answers.set(name, status),
    phone(name: string) {
      const secret = createECDH('prime256v1');
      secret.generateKeys();
      const auth = randomBytes(16);
      const path = `/send/${randomBytes(12).toString('hex')}`;
      phones.set(path, { name, secret, auth });
      return {
        endpoint: `${origin()}${path}`,
        keys: { p256dh: secret.getPublicKey('base64url'), auth: auth.toString('base64url') },
      };
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
