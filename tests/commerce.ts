import { type User } from './people';
import type { MerchantEvent } from '../src/connector';
import { scoped } from '../src/db';
import { commerceKey } from '../src/integrations';
import { receiveMerchant, signMerchant } from '../src/merchant';
import { listContacts, readContact, readConversation } from '../src/records';
import { actSales, readSales, readSalesFilters, salesAction } from '../src/sales';
import { actions, actWorkspace } from '../src/workspace';

export const act = (user: User, workspace: string, data: object) =>
  actWorkspace(user, workspace, actions.parse(data)) as Promise<any>;
export const sell = (user: User, workspace: string, data: object) =>
  actSales(user.id, workspace, salesAction.parse(data));
export const sales = (user: User, workspace: string, query: Record<string, string> = {}) =>
  readSales(user.id, workspace, readSalesFilters(new URLSearchParams(query)));

/** One business with its first customer, and the shortest way to do what its staff do. */
export async function shop(owner: User, name: string, template: 'education' | 'retail' = 'education') {
  const { id } = await act(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template,
  });
  const contact = (await listContacts(owner.id, id, {})).rows[0].id;
  const conversation = (await readContact(owner.id, id, contact)).contact.conversations[0].id;
  const key = await scoped('', id, (tx) => commerceKey(tx, id));
  const chat = (person = owner) => readConversation(person.id, id, conversation);
  const deal = async (title: string, person = owner) =>
    (await act(person, id, { action: 'opportunity', conversation, name: title })).id as string;
  const say = async (text: string, person = owner, extra: object = {}) =>
    act(person, id, {
      action: 'reply',
      conversation,
      text,
      lastMessage: (await chat(person)).latest,
      request: crypto.randomUUID(),
      ...extra,
    });
  const offer = async (opportunity: string, what: object, person = owner) => {
    const quote = await act(person, id, { action: 'quote', opportunity, ...what });
    await say(quote.url, person);
    return quote as { id: string; ref: string; url: string; offer: { name: string; amount: number } };
  };
  const event = async (
    fields: Omit<MerchantEvent, 'id' | 'occurredAt'> & { [key: string]: unknown },
    signedWith = key,
  ) => {
    const raw = JSON.stringify({ id: crypto.randomUUID(), occurredAt: new Date().toISOString(), ...fields });
    const time = String(Math.floor(Date.now() / 1000));
    return (await receiveMerchant(id, time, signMerchant(signedWith, time, raw), raw)).status;
  };
  const order = async (ref: string) => (await chat()).orders.find((row) => row.ref === ref)!;
  const stage = async (opportunity: string) =>
    (await chat()).opportunities.find((row) => row.id === opportunity)!.stage;
  const join = async (user: User, role: string) => {
    const { url } = await act(owner, id, { action: 'invite', email: user.email, role });
    await act(user, id, { action: 'join', token: url.split('.').at(-1) });
  };
  const query = async <T>(sql: string, values: unknown[] = []) =>
    (await scoped('', id, (tx) => tx.query<T & Record<string, unknown>>(sql, values))).rows as T[];
  return { id, owner, contact, conversation, key, chat, deal, say, offer, event, order, stage, join, query };
}
export type Shop = Awaited<ReturnType<typeof shop>>;
