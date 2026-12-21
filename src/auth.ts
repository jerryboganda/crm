import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { drizzle } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { pgTable, text, timestamp, boolean } from 'drizzle-orm/pg-core';
import { database, origin } from './db';
import { ClientError } from './http';

const mailDirectory = process.env.CRM_LOCAL_AUTH_MAIL_DIR;

async function writeTestMail(purpose: 'verify-email' | 'reset-password', to: string, url: string) {
  if (!mailDirectory || !to.toLowerCase().endsWith('.test')) return;
  await mkdir(mailDirectory, { recursive: true, mode: 0o700 });
  await writeFile(join(mailDirectory, `${crypto.randomUUID()}.json`), JSON.stringify({ purpose, to, url }), {
    flag: 'wx',
    mode: 0o600,
  });
}

const id = () => text('id').primaryKey();
const time = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ({ createdAt: time('createdAt').notNull(), updatedAt: time('updatedAt').notNull() });
const schema = {
  user: pgTable('user', {
    id: id(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull(),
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
};

async function makeAuth() {
  const connection = await database();
  const db =
    connection.mode === 'postgres-fixture'
      ? drizzlePg(connection.identityDb, { schema })
      : drizzle(connection.db, { schema });
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: !!mailDirectory }),
    baseURL: origin,
    secret: connection.secret,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: !!mailDirectory,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: mailDirectory
        ? ({ user, url }) => writeTestMail('reset-password', user.email, url)
        : undefined,
    },
    emailVerification: mailDirectory
      ? {
          sendOnSignUp: true,
          sendOnSignIn: true,
          sendVerificationEmail: ({ user, url }) => writeTestMail('verify-email', user.email, url),
        }
      : undefined,
    databaseHooks: mailDirectory
      ? {
          user: {
            create: {
              before: async ({ email }) => {
                if (!email.toLowerCase().endsWith('.test')) {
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
    session: { expiresIn: 60 * 60 * 12 },
  });
}
let service: ReturnType<typeof makeAuth> | undefined;
export const auth = () => (service ??= makeAuth());

export async function requireUser(request: Request) {
  const session = await (await auth()).api.getSession({ headers: request.headers });
  if (!session || (mailDirectory && !session.user.emailVerified)) throw new ClientError(401, 'signIn');
  return session.user;
}
