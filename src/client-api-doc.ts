import { z } from 'zod';
import { collections, item, scopes } from './client-api.ts';
import { neutralNames } from './platform-names.ts';
import type { Resource } from './resources.ts';

const text = z.string();
const some = text.nullable();
const moment = z.iso.datetime();
const whenever = moment.nullable();
const minor = z
  .number()
  .int()
  .meta({ description: 'In the smallest unit of the currency. 900 with GBP is 9.00.' });
const currency = text.regex(/^[A-Z]{3}$/);

/** What each record looks like to a client's program. The tests hold real answers against these. */
export const records = {
  contact: z.strictObject({
    id: z.uuid(),
    name: text,
    phones: z.array(text),
    emails: z.array(text),
    country: some,
    language: some,
    timeZone: some.meta({ description: 'An IANA name such as Africa/Cairo. Null while nobody has said.' }),
    interests: z.array(text),
    labels: z.array(text).meta({
      description:
        'The names of the labels on this contact, by name. Archived labels are left out. When the business renames, archives or restores a label itself, no contact.changed is sent.',
    }),
    fields: z.record(text, z.union([text, z.number()])).meta({
      description:
        'The fields this business added, by the key shown in its settings. A field nobody filled in is left out. Dates are plain days such as 2026-03-09, without a time zone.',
    }),
    profession: some.meta({
      deprecated: true,
      description: 'Deprecated. The same value as `fields.profession`. Read it there.',
    }),
    marketing: z.enum(['opt-in', 'opt-out']).nullable().meta({
      description:
        'A refusal in any conversation makes this opt-out. An opt-in was given in at least one of them and holds for the number or address of that conversation.',
    }),
    mergedInto: z.uuid().nullable().meta({
      description:
        'The contact this one was merged into, because both are one person. Conversations and orders are there. Null again when the merge is undone.',
    }),
    erased: z.boolean().meta({ description: 'Removed at the request of the owner. Delete your copy.' }),
    createdAt: moment,
    updatedAt: moment,
  }),
  conversation: z.strictObject({
    id: z.uuid(),
    contact: z.uuid(),
    channel: text,
    team: some,
    assignee: some,
    priority: z.enum(['high', 'normal', 'low']).nullable(),
    waitingSince: whenever,
    firstReplyAt: whenever,
    lastMessageAt: whenever,
    resolvedAt: whenever,
    createdAt: moment,
  }),
  opportunity: z.strictObject({
    id: z.uuid(),
    conversation: z.uuid(),
    contact: z.uuid(),
    name: text,
    stage: z.enum([
      'New',
      'Interested',
      'Offer sent',
      'Awaiting payment',
      'Paid',
      'Active',
      'Fulfilled',
      'Lost',
    ]),
    stageName: z.strictObject({ en: text, ar: text }).meta({
      description: 'What the business calls this stage. It can change at any time, so decide by stage.',
    }),
    lostReason: some,
    createdAt: moment,
  }),
  order: z.strictObject({
    id: text,
    opportunity: z.uuid(),
    contact: z.uuid(),
    status: z.enum(['awaiting', 'paid', 'fulfilled']),
    name: text,
    kind: z.enum(['initial', 'renewal', 'top_up']),
    amount: minor,
    currency,
    refunded: minor,
    lines: z.array(z.strictObject({ sku: some, name: text, quantity: z.number().int(), unitAmount: minor })),
    paidAt: whenever,
    activeAt: whenever,
    accessUntil: whenever,
    dispatchedAt: whenever,
    createdAt: moment,
  }),
  product: z.strictObject({
    id: text,
    name: text,
    amount: minor,
    currency,
    stock: z.number().int().nullable(),
    active: z.boolean(),
    managedOnSite: z.boolean(),
    priceUntil: whenever,
    attributes: z.record(text, z.union([text, z.number(), z.array(text)])).meta({
      description:
        'What the business says about this item, by the key shown in its settings. A choice is a list of values, because one item can suit several. One without a value is left out. Dates are plain days.',
    }),
    validFor: some.meta({
      description:
        'How long it lasts once bought: `P90D`, `P12W`, `P3M`, `P1Y` or `unlimited`. Null while nobody has said.',
    }),
    links: z.strictObject({ en: some, ar: some }).meta({
      description: 'The approved web page about this item, for each language.',
    }),
    updatedAt: moment,
  }),
} satisfies Record<Resource, z.ZodType>;

const shape = (schema: z.ZodType, io: 'input' | 'output' = 'output') => {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io });
  return rest;
};
const json = (schema: object) => ({ 'application/json': { schema } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const refusal = (description: string) => ({ description, content: json(ref('error')) });
const refusals = {
  400: refusal('A field is missing or has the wrong form'),
  401: refusal('The key is unknown, revoked or past its date'),
  403: refusal('The key may not do this'),
  429: refusal('More than 600 requests in a minute. Wait for the seconds in Retry-After'),
};
const notFound = refusal('No such record in this business');
const needs = (scope: string) => `Needs the permission \`${scope}\`.`;

const paths = Object.fromEntries(
  Object.entries(collections).flatMap(([name, { resource, scope }]) => {
    const id = name === 'orders' ? 'reference' : name === 'catalogue' ? 'sku' : 'id';
    const parameters = [{ name: id, in: 'path', required: true, schema: { type: 'string' } }];
    return [
      [
        `/${name}`,
        {
          get: {
            operationId: `list_${name}`,
            description: `Oldest first. ${needs(scope)}`,
            parameters: [
              {
                name: 'after',
                in: 'query',
                description: 'The `next` value of the page before',
                schema: { type: 'string' },
              },
              {
                name: 'limit',
                in: 'query',
                schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
              },
            ],
            responses: {
              200: {
                description: 'One page. `next` is null on the last one',
                content: json({
                  type: 'object',
                  required: ['data', 'next'],
                  properties: {
                    data: { type: 'array', items: ref(resource) },
                    next: { type: ['string', 'null'] },
                  },
                }),
              },
              ...refusals,
            },
          },
        },
      ],
      [
        `/${name}/{${id}}`,
        {
          get: {
            operationId: `read_${resource}`,
            description: needs(scope),
            parameters,
            responses: {
              200: { description: 'The record', content: json(ref(resource)) },
              ...refusals,
              404: notFound,
            },
          },
          ...(name === 'catalogue' && {
            put: {
              operationId: 'save_product',
              description: `Says what the item should be, so a repeat changes nothing. ${needs('catalogue:write')}`,
              parameters,
              requestBody: { required: true, content: json(shape(item, 'input')) },
              responses: {
                200: { description: 'The item as saved', content: json(ref(resource)) },
                ...refusals,
                409: refusal('The connected website owns this item, or the business is closing'),
                413: refusal('The body is larger than 32 KB'),
                422: refusal(
                  'The price is not in the currency of the business, or `about` names an attribute that is unknown or whose value does not fit',
                ),
              },
            },
          }),
        },
      ],
    ];
  }),
);

export const describeApi = (base: string, name = neutralNames.en) => ({
  openapi: '3.1.0',
  info: {
    title: `${name} client API`,
    version: '1',
    description:
      'Reads the records of one business, and keeps its catalogue. The key decides which business.',
  },
  servers: [{ url: `${base}/api/v1` }],
  security: [{ key: [] }],
  paths,
  components: {
    securitySchemes: {
      key: { type: 'http', scheme: 'bearer', description: `Permissions: ${scopes.join(', ')}` },
    },
    schemas: {
      ...Object.fromEntries(Object.entries(records).map(([name, schema]) => [name, shape(schema)])),
      error: {
        type: 'object',
        required: ['error'],
        properties: { error: { type: 'string' }, about: { type: 'string' } },
      },
    },
  },
});
