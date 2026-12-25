import type { LiveShop, liveShops } from './live-shop';
import { asOwner, type User } from './people';
import { type Broadcasts, broadcastAction, broadcasts } from '../src/broadcasts';
import { catchUp } from '../src/catch-up';
import { actCosts, costAction, type Costs, type PriceSheet, readCosts } from '../src/charges/costs';
import { conversationConsent } from '../src/consent';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';

/** Businesses whose WhatsApp messages cost money, for the specs about counting and paying for them. */
export function paidShops({ shop, work, now, query }: ReturnType<typeof liveShops>) {
  const costs = (at: LiveShop, by: User = at.owner, month?: string) =>
    readCosts(by.id, at.workspace, { month });
  const sets = async (at: LiveShop, data: object, by: User = at.owner) =>
    (await actCosts(by.id, at.workspace, costAction.parse(data))) as Costs;
  const uploads = async (at: LiveShop, data: object, by: User = at.owner) =>
    (await actCosts(by.id, at.workspace, costAction.parse({ action: 'upload', ...data }))) as PriceSheet;
  const price = (at: LiveShop, market: string, category: string, amount: string, fields: object = {}) =>
    sets(at, {
      action: 'price',
      market,
      category,
      price: amount,
      currency: 'USD',
      startsOn: '2026-01-01',
      ...fields,
    });
  const limits = (at: LiveShop, fields: object = {}) =>
    sets(at, {
      action: 'limits',
      paidFollowups: true,
      cap: null,
      currency: null,
      warnShare: 80,
      ...fields,
    });

  /** One approved offer, no quiet hours, and people who agreed to offers and last wrote two days ago. */
  async function market(name: string, phones: string[]) {
    const at = await shop(name);
    at.inbox.message_templates = [
      {
        name: 'spring_offer',
        language: 'en_GB',
        category: 'MARKETING',
        status: 'APPROVED',
        components: [{ type: 'BODY', text: 'Hello {{1}}, our spring bikes are here.' }],
      },
    ];
    await catchUp({ workspace_id: at.workspace } as never);
    const policy = {
      quietFrom: '00:00',
      quietTo: '00:00',
      perDay: 5,
      perWeek: 14,
      perDeal: 1,
      consent: 'recorded',
    };
    await outreachSettings(
      at.owner.id,
      at.workspace,
      outreachSettingsAction.parse({ action: 'save-policy', policy }),
    );
    for (const [index, phone] of phones.entries()) {
      const contact = {
        id: Math.floor(Math.random() * 1e9),
        name: `Customer ${index + 1}`,
        phone_number: phone,
      };
      await at.deliver((await at.says('Hello there', {}, contact)).event);
    }
    const chats = await query<{ id: string }>(
      at.workspace,
      'select id from conversations where channel_id is not null order by created_at,id',
    );
    for (const { id } of chats)
      await conversationConsent(at.owner.id, at.workspace, id, {
        purpose: 'marketing',
        status: 'opt-in',
        source: 'Ticked the box in the shop',
      });
    await work();
    await asOwner(
      `update messages set created_at=created_at-interval '2 days' where workspace_id=$1
         and conversation_id in (select id from conversations where channel_id is not null)`,
      [at.workspace],
    );
    return at;
  }
  /** Runs everything that is planned, as if its time had come. */
  const run = async (at: LiveShop, rounds = 4) => {
    for (let round = 0; round < rounds; round++) {
      await asOwner(
        "update outreach set due_at=now() where workspace_id=$1 and state='scheduled' and reason is null and due_at>now()",
        [at.workspace],
      );
      await now(at.workspace);
      await work(1);
    }
  };
  /** A broadcast to everyone who agreed. */
  async function offer(at: LiveShop) {
    const does = (data: object) =>
      broadcasts(at.owner.id, at.workspace, broadcastAction.parse(data)) as Promise<Broadcasts>;
    const [{ id: channel }] = await query<{ id: string }>(
      at.workspace,
      "select id from channels where kind='whatsapp'",
    );
    const id = crypto.randomUUID();
    const saved = await does({
      action: 'save',
      id,
      revision: null,
      name: 'Spring bikes',
      channel,
      audience: {
        language: 'en',
        labels: [],
        interests: [],
        professions: [],
        countries: [],
        stages: [],
        bought: 'any',
        product: null,
        wroteWithin: null,
        silentFor: null,
      },
      en: null,
      ar: null,
      templates: { en: { name: 'spring_offer', values: { 1: 'name' } } },
      due: null,
      perMinute: 60,
    });
    const { revision } = saved.rows.find((row) => row.id === id)!;
    return { id, approve: () => does({ action: 'approve', id, revision }), does };
  }
  const waiting = (at: LiveShop) =>
    query<{ state: string; reason: string | null }>(
      at.workspace,
      "select state,reason from outreach where state<>'sent' order by due_at,id",
    );
  /** Delivered messages without the trouble of sending each one. `day` is a day of 2026. */
  async function counts(
    at: LiveShop,
    rows: { day: string; country: string | null; category: string; more?: object }[],
  ) {
    const [{ id: channel }] = await query<{ id: string }>(
      at.workspace,
      "select id from channels where kind='whatsapp'",
    );
    const [{ id: chat }] = await query<{ id: string }>(at.workspace, 'select id from conversations limit 1');
    for (const { day, country, category, more } of rows) {
      const id = crypto.randomUUID();
      await asOwner(
        `insert into messages (workspace_id,id,conversation_id,direction,text,state,created_at) values ($1,$2,$3,'outgoing','x','sent',$4)`,
        [at.workspace, id, chat, `${day}T12:00:00Z`],
      );
      const row = { channel, exempt: null, followup: false, ...more };
      await asOwner(
        `insert into message_charges (workspace_id,message_id,channel_id,delivered_at,country,category,exempt,followup)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [at.workspace, id, row.channel, `${day}T12:00:00Z`, country, category, row.exempt, row.followup],
      );
    }
  }
  return { counts, costs, sets, uploads, price, limits, market, run, offer, waiting };
}
