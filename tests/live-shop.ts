import { createHmac } from 'node:crypto';
import { expect, type test as Test } from '@playwright/test';
import { fakeChatwoot } from './fake-chatwoot';
import { asOwner, person, type User } from './people';
import { readAll } from './records-of';
import { catchUp } from '../src/catch-up';
import { receiveChatwoot } from '../src/chatwoot-webhook';
import { scoped } from '../src/db';
import { credentialsFor } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { planOutreach } from '../src/outreach';
import { usualPermissions } from '../src/permissions';
import { handlers } from '../src/worker';
import { actWorkspace } from '../src/workspace';

let clock = Date.now();
/** The planner remembers its last round for the whole process, so specs that share one must share this clock. */
export const planNow = () => planOutreach((clock += 120_000));

/** The date on the wall of these businesses. Late in the evening it is already the next one there. */
export const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', dateStyle: 'short' }).format();

/** Businesses connected to a stand-in message server, for specs that call the services in process. */
export function liveShops(test: typeof Test) {
  let server: Awaited<ReturnType<typeof fakeChatwoot>>;
  test.beforeAll(async () => {
    server = await fakeChatwoot('messaging-platform-token');
    process.env.CRM_CHATWOOT_URL = server.url;
    process.env.CRM_TELEGRAM_API = server.url;
    process.env.CRM_CHATWOOT_PLATFORM_TOKEN = 'messaging-platform-token';
  });
  test.afterAll(async () => {
    delete process.env.CRM_CHATWOOT_URL;
    delete process.env.CRM_TELEGRAM_API;
    delete process.env.CRM_CHATWOOT_PLATFORM_TOKEN;
    await server.close();
  });

  const places: string[] = [];
  /** Work of these shops: what is due, and what another spec has just taken. */
  const open = async () => {
    const found: { id: string; taken: boolean }[] = [];
    for (const workspace of places)
      found.push(
        ...(
          await scoped('', workspace, (tx) =>
            tx.query<{ id: string; taken: boolean }>(
              `select id,run_at>now() taken from jobs where failed_at is null
                 and (run_at<=now() or (attempts>0 and last_error is null))`,
            ),
          )
        ).rows,
      );
    return found;
  };
  /**
   * Specs share one queue on PostgreSQL, and one look takes 64 jobs of all of them. So a round there lasts until the
   * work that these shops had at its start is done, by this spec or by the one that took it.
   */
  const work = async (rounds = 3) => {
    for (let round = 0; round < rounds; round++) {
      if (!process.env.CRM_TEST_DATABASE_URL) {
        await runJobs(handlers, 64);
        continue;
      }
      const mine = new Set((await open()).map(({ id }) => id));
      await runJobs(handlers, 64);
      let quiet = Date.now();
      for (const until = Date.now() + 20_000; Date.now() < until && Date.now() - quiet < 5000;) {
        const left = (await open()).filter(({ id, taken }) => taken || mine.has(id));
        if (!left.length) break;
        if (left.some(({ taken }) => !taken)) {
          if (await runJobs(handlers, 64)) quiet = Date.now();
          // Nothing could be taken, so what is left waits for something else, such as a pause.
          else if (left.every(({ taken }) => !taken)) break;
        }
        await new Promise((done) => setTimeout(done, 50));
      }
    }
  };
  const now = (workspace: string) =>
    scoped('', workspace, (tx) => tx.query('update jobs set run_at=now() where failed_at is null'));
  const query = async <T>(workspace: string, sql: string, args: unknown[] = []) =>
    (await scoped('', workspace, (tx) => tx.query<T>(sql, args))).rows;

  /** A business with a live WhatsApp number, connected the way the worker does it. */
  async function shop(name: string, number = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`) {
    const owner = await person(`${name} owner`);
    const { id: workspace } = (await actWorkspace(owner, '', {
      action: 'create',
      name,
      locale: 'en',
      currency: 'GBP',
      timeZone: 'Africa/Cairo',
      template: 'retail',
    })) as { id: string };
    places.push(workspace);
    // Work that the businesses of earlier tests left behind may come first.
    let external_id: string | undefined;
    for (let round = 0; !external_id && round < 20; round++) {
      await work();
      const rows = await query<{ external_id: string }>(
        workspace,
        "select external_id from integrations where kind='chatwoot'",
      );
      if (await scoped('', workspace, (tx) => credentialsFor(tx, workspace, 'chatwoot')))
        external_id = rows[0]?.external_id;
    }
    if (!external_id)
      throw new Error(
        `${name} was not connected: ${JSON.stringify(await query(workspace, 'select kind,attempts,run_at,failed_at,last_error from jobs'))}`,
      );
    const account = Number(external_id);
    const inbox = server.addInbox(account, {
      name: `${name} WhatsApp`,
      channel_type: 'Channel::Whatsapp',
      phone_number: number,
    });
    await catchUp({ workspace_id: workspace } as never);
    const deliver = async (event: object, later = 0) => {
      const secret = (await scoped('', workspace, (tx) => credentialsFor(tx, workspace, 'chatwoot')))!
        .secrets[0];
      const body = JSON.stringify(event);
      const stamp = String(Math.floor(Date.now() / 1000) + later);
      return receiveChatwoot(
        workspace,
        new Request('http://127.0.0.1/hook', {
          method: 'POST',
          body,
          headers: {
            'x-chatwoot-timestamp': stamp,
            'x-chatwoot-signature': `sha256=${createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex')}`,
          },
        }),
      );
    };
    const customer = {
      id: Math.floor(Math.random() * 1e9),
      name: 'Mona Adel',
      phone_number: '+201000000001',
    };
    const says = async (content: string, fields: object = {}, contact = customer) => {
      const chat = server.chat(account, inbox.id, contact);
      const message = server.addMessage(chat, { content, ...fields });
      return { chat, message, event: server.event('message_created', chat, message) };
    };
    return { owner, workspace, account, inbox, deliver, customer, says };
  }
  type Shop = Awaited<ReturnType<typeof shop>>;

  const only = async ({ owner, workspace }: Shop, by: User = owner) => {
    const records = (await readAll(by.id, workspace)).filter(({ conversation }) => conversation.kind);
    expect(records).toHaveLength(1);
    return records[0];
  };
  const reply = async (at: Shop, text: string, extra: object = {}) => {
    const { conversation, latest } = await only(at);
    return (await actWorkspace(at.owner, at.workspace, {
      action: 'reply',
      conversation: conversation.id,
      text,
      lastMessage: latest,
      request: crypto.randomUUID(),
      ...extra,
    })) as { id: string };
  };
  const state = async (at: Shop, id: string) =>
    (
      await query<{ state: string; failure: string | null }>(
        at.workspace,
        'select state,failure from messages where id=$1',
        [id],
      )
    )[0];
  const sentTimes = (text: string) => server.messages.filter(({ content }) => content === text).length;

  /** WhatsApp reports that everything this business sent has reached a phone, or was even read. */
  const arrive = async (at: Shop, status = 'delivered') => {
    for (const message of server.messages) {
      if (message.account_id !== at.account || message.message_type !== 'outgoing') continue;
      if (message.status === 'failed') continue;
      message.status = status;
      const chat = server.conversations.find(({ id }) => id === message.conversation_id)!;
      await at.deliver(server.event('message_updated', chat, message));
    }
  };

  /** Somebody who joined, with the rights that an accepted invitation gives. */
  async function colleague(at: Shop, name: string, role = 'agent') {
    const user = await person(name);
    await asOwner(
      'insert into memberships (workspace_id,user_id,role,name,permissions) values ($1,$2,$3,$4,$5)',
      [at.workspace, user.id, role, name, usualPermissions(role)],
    );
    return user;
  }

  return {
    get server() {
      return server;
    },
    shop,
    work,
    now,
    query,
    only,
    reply,
    state,
    sentTimes,
    arrive,
    colleague,
  };
}
export type LiveShop = Awaited<ReturnType<ReturnType<typeof liveShops>['shop']>>;
