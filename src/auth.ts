import { createHash } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getIP } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { drizzle } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { pgTable, text, timestamp, boolean, integer } from 'drizzle-orm/pg-core';
import { noteSignOut } from './attendance.ts';
import { isProduction, linksOnly, sendsMail, signupOpen, verifiesAccounts } from './config.ts';
import { database, origin, scoped } from './db.ts';
import { forgetOthers } from './devices.ts';
import { ClientError } from './http.ts';
import { identity } from './identity.ts';
import { clientAddress, limit, take } from './limits.ts';
import { linkFits } from './links.ts';
import { sendMail } from './mail.ts';
import { placeOf } from './places.ts';
import { platformLook } from './platform-look.ts';
import { neutralNames } from './platform-names.ts';

const addressHeader = 'x-crm-client-address';

const id = () => text('id').primaryKey();
const time = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ({
  createdAt: time('createdAt').notNull(),
  updatedAt: time('updatedAt').notNull(),
});
const schema = {
  user: pgTable('user', {
    id: id(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull(),
    twoFactorEnabled: boolean().notNull().default(false),
    image: text(),
    ...created(),
  }),
  session: pgTable('session', {
    id: id(),
    token: text().notNull().unique(),
    userId: text().notNull(),
    expiresAt: time('expiresAt').notNull(),
    ipAddress: text(),
    userAgent: text(),
    mfaVerified: boolean().notNull().default(false),
    ...created(),
  }),
  account: pgTable('account', {
    id: id(),
    userId: text().notNull(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    password: text(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: time('accessTokenExpiresAt'),
    refreshTokenExpiresAt: time('refreshTokenExpiresAt'),
    scope: text(),
    ...created(),
  }),
  verification: pgTable('verification', {
    id: id(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: time('expiresAt').notNull(),
    ...created(),
  }),
  twoFactor: pgTable('twoFactor', {
    id: id(),
    userId: text().notNull(),
    secret: text().notNull(),
    backupCodes: text().notNull(),
    verified: boolean().notNull().default(true),
    failedVerificationCount: integer().notNull().default(0),
    lockedUntil: time('lockedUntil'),
  }),
};

type Connection = Awaited<ReturnType<typeof database>>;
async function invited(connection: Connection, email: string) {
  const sql = 'select 1 from open_invitations($1) union all select 1 where owner_approved($1)';
  const { rows } =
    connection.mode === 'postgres'
      ? await connection.identityDb.query(sql, [email])
      : await connection.db.query(sql, [email]);
  return rows.length > 0;
}

/** A link asked for on a client's own address opens there, under that client's name. */
async function fromHere(link: string, request?: Request): Promise<[url: string, business?: string]> {
  if (!request) return [link];
  const { origin: here, brand } = await placeOf(request.headers);
  const { pathname, search } = new URL(link);
  return [here + pathname + search, brand?.name];
}

const perOffice = { window: 60, max: 60 };

/** An office shares one address, so guesses are held back for each account that is tried from it. */
async function limitGuesses(email: unknown, address: string) {
  const account = createHash('sha256').update(String(email).toLowerCase()).digest('hex');
  const { allowed, retryAfter } = await take(`guess:${address}:${account}`, 3, 10);
  if (!allowed)
    throw new APIError(
      'TOO_MANY_REQUESTS',
      { message: 'Too many requests. Please try again later.' },
      { 'x-retry-after': String(retryAfter) },
    );
}

const byInvitation = () =>
  new APIError('FORBIDDEN', {
    code: 'INVITATION_REQUIRED',
    message: 'Ask a workspace owner to invite this email address.',
  });

async function makeAuth() {
  const connection = await database();
  const verified = verifiesAccounts();
  const mail = sendsMail();
  const db =
    connection.mode === 'postgres'
      ? drizzlePg(connection.identityDb, { schema })
      : drizzle(connection.db, { schema });
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
      transaction: verified,
    }),
    baseURL: origin,
    trustedOrigins: async (request) => (request ? [(await placeOf(request.headers)).origin] : [origin]),
    secret: connection.secret,
    appName: neutralNames.en,
    plugins: verified ? [twoFactor()] : [],
    advanced: { ipAddress: { ipAddressHeaders: [addressHeader] } },
    rateLimit: {
      enabled: isProduction(),
      // For everybody at one address. `limitGuesses` counts the passwords for each account, and the authenticator
      // locks an account by itself after ten wrong codes.
      customRules: {
        '/sign-in/email': perOffice,
        '/two-factor/verify-totp': perOffice,
        '/two-factor/verify-backup-code': perOffice,
      },
      customStorage: {
        get: async () => null,
        set: async () => {},
        consume: (key, { max, window }) => take(`auth:${key}`.slice(0, 200), max, window),
      },
    },
    disabledPaths: ['/two-factor/disable', '/two-factor/get-totp-uri', '/two-factor/generate-backup-codes'],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: mail,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: mail
        ? async ({ user, url }, request) => {
            await sendMail('reset-password', user.email, ...(await fromHere(url, request)));
          }
        : undefined,
    },
    emailVerification: mail
      ? {
          sendOnSignUp: true,
          sendOnSignIn: true,
          sendVerificationEmail: async ({ user, url }, request) => {
            await sendMail('verify-email', user.email, ...(await fromHere(url, request)));
          },
        }
      : undefined,
    hooks: {
      before: createAuthMiddleware(async ({ path, body, headers, context }) => {
        if (path === '/sign-in/email' && isProduction())
          await limitGuesses(body?.email, (headers && getIP(headers, context.options)) ?? 'unknown');
        // Runs before the address is looked up, so a stranger cannot learn who has an account.
        if (path === '/sign-up/email' && linksOnly() && !(await linkFits(body?.link, body?.email)))
          throw byInvitation();
      }),
    },
    databaseHooks: verified
      ? {
          session: {
            create: {
              before: async (session, context) => ({
                data: {
                  ...session,
                  mfaVerified:
                    context?.path === '/two-factor/verify-totp' ||
                    context?.path === '/two-factor/verify-backup-code',
                },
              }),
            },
          },
          user: {
            create: {
              before: async ({ email }) => {
                if (!signupOpen() && !(await invited(connection, email))) throw byInvitation();
                if (!isProduction() && !email.toLowerCase().endsWith('.test')) {
                  throw new APIError('BAD_REQUEST', {
                    code: 'SYNTHETIC_EMAIL_REQUIRED',
                    message: 'Use a synthetic .test address in the local mail fixture.',
                  });
                }
              },
            },
          },
        }
      : undefined,
    session: {
      expiresIn: 60 * 60 * 12,
      additionalFields: {
        mfaVerified: { type: 'boolean', defaultValue: false, input: false },
      },
    },
  });
}
let service: ReturnType<typeof makeAuth> | undefined;
export function auth() {
  service ??= makeAuth().catch((error) => {
    service = undefined;
    throw error;
  });
  return service;
}

export async function handleAuth(request: Request) {
  const headers = new Headers(request.headers);
  headers.set(addressHeader, clientAddress(request.headers));
  const { handler, api } = await auth();
  // The mail about an account goes out while its transaction is open, and needs the name of the service.
  if (sendsMail()) await platformLook();
  // Read first, because nothing is left of the sign-in afterwards.
  const leaving = new URL(request.url).pathname.endsWith('/sign-out')
    ? await api.getSession({ headers: request.headers }).catch(() => null)
    : null;
  const response = await handler(new Request(request, { headers }));
  if (leaving && response.ok)
    await noteSignOut(leaving.user.id, leaving.session).catch(() =>
      console.error('A sign-out could not be written down'),
    );
  if (response.ok && request.url.endsWith('/revoke-other-sessions')) {
    // A phone whose sign-in had already run out holds no session to end, and would go on being told.
    const { user, session } = (await api.getSession({ headers })) ?? {};
    if (user) await identity((tx) => forgetOthers(tx, user.id, session!.id));
  }
  return response;
}

function privileged(person: string) {
  return scoped(person, '', async (tx) => {
    const { rows } = await tx.query(
      `select 1 where is_operator($1) or exists (select 1 from memberships
       where user_id=$1 and revoked_at is null and role in ('owner','manager'))`,
      [person],
    );
    return rows.length > 0;
  });
}

export async function requireUser(request: Request) {
  const session = await (await auth()).api.getSession({ headers: request.headers });
  if (!session || (sendsMail() && !session.user.emailVerified)) throw new ClientError(401, 'signIn');
  await limit('api', session.user.id);
  const enrolled = 'twoFactorEnabled' in session.user && session.user.twoFactorEnabled === true;
  const mfaVerified = enrolled && session.session.mfaVerified === true;
  // Owners, managers and operators must use an authenticator; for everyone else it is their own choice.
  // Once it is on, a session that never gave a code opens nothing.
  if (verifiesAccounts() && !mfaVerified) {
    if (enrolled) throw new ClientError(403, 'mfaSignIn');
    if (await privileged(session.user.id)) throw new ClientError(403, 'mfaRequired');
  }
  const { id, createdAt } = session.session;
  return { ...session.user, sessionId: id, mfaEnrolled: enrolled, signIn: { id, createdAt } };
}
