# Connecting a business website

This page is for the people who build a client's website. It explains how that website and Conversation Sales
exchange prices, orders and accounts. Every client uses the same contract. The app holds no code for any one client.

A client can connect in three ways, and may start with the simplest:

| Way | What the client provides | What works |
|---|---|---|
| Nothing online | Its catalogue in this app | Quotes, stock, offline payments with a second person's approval, dispatch |
| A payment page | A payment link containing `{ref}`, plus signed payment events | The above, plus payment through that page |
| A website | The API below, plus signed events | Live prices, eligibility, account linking, automatic access, daily reconciliation |

The owner sets the addresses in Settings, Connections. The signing key is made there and shown once.

## Events the website sends

`POST /api/webhooks/merchant/<workspace>` with a JSON body and two headers:

- `x-event-time`: Unix time in seconds. It must be within five minutes of now.
- `x-event-signature`: hex HMAC-SHA256 of `<time>.<raw body>` with the signing key.

The answer is `200` with a `status`: `applied`, `ignored` (already known), `duplicate` (same event id), `pending`
(waiting for an earlier event) or `needs_review` (stored, and shown to the owner with a repair action). Retry on any
`5xx`, `429` or lost answer with the **same event id**. The event is stored before it is acted on.

| Event | Meaning | Fields besides `id`, `event`, `occurredAt` |
|---|---|---|
| `registration` | A customer signed in and agreed to be linked | `account.id`, `account.hint`, `link` |
| `checkout` | The customer opened the checkout | `ref`, optional `orderId`, `amount`, `currency` |
| `payment` | Money has settled | `orderId`, `amount`, `currency`, and `ref` or `parentOrderId`; optional `kind`, `items`, `accessUntil` |
| `activation` | Access is on. For goods, `fulfilment` means the same: delivered | `orderId`, optional `accessUntil` |
| `refund` | Money went back, in part or in full | `orderId`, `refundId`, `amount`, `currency` |
| `dispatch` | Goods have left | `orderId`, optional `carrier`, `tracking` |
| `expiry` | Access has ended | `orderId` |

Rules that keep the figures right:

- `ref` is the 32-character reference from this app's payment link. Keep it with the order. It says nothing about the
  customer, and nothing else about the customer may be put in an address.
- `orderId` is the website's own order number. It never changes and is never used twice.
- Amounts are whole numbers in the smallest unit of the currency. Times are ISO 8601 with an offset.
- Paid and active are different events. If access waits for something, send `payment` first and `activation` later.
- A renewal or top-up is a new `payment` with its own `orderId`, `kind` set to `renewal` or `top_up`, and
  `parentOrderId` set to the first order.
- Send `payment` only when the payment provider has confirmed it to the website's server, never because the customer's
  browser came back.

Valid examples of every event are in [connector-events.json](connector-events.json). A test checks them.

## Calls this app makes to the website

The base address must be `https` on the public internet. Each call carries `x-request-time` and
`x-request-signature`, the hex HMAC-SHA256 of `<time>.<METHOD>.<path and query>.<raw body>` with the same key. Refuse
calls older than five minutes. Answer in JSON within ten seconds. Redirects are not followed.

| Call | Body or query | Answer |
|---|---|---|
| `GET /offers` | `account`, `country`, both optional | `{"offers": [...]}` |
| `POST /quotes` | `ref`, `account`, `items[{id, quantity}]`, `returnUrl` | The price, its lines, `expiresAt` and `checkoutUrl` |
| `POST /accounts/find` | `phone` or `email` | `{"accounts": [{"id", "hint"}]}` with masked hints |
| `POST /accounts/link` | `link`, optional `account` | `{"url"}` of a page where the customer signs in and agrees |
| `GET /changes` | `cursor`, absent the first time | `{"events": [...], "cursor", "more"}`, oldest first |

- **Offers** have `id`, `name`, `amount`, `currency`, and optionally `regularAmount`, `region`, `inclusions`, `kind`,
  `stock`, `needsDispatch`, `eligible`, `reason` and `validUntil`. Decide eligibility on the website, for the given
  account. Without an account, list what anyone may buy.
- **Quotes** answer with `amount`, `currency`, `items[{id, name, unitAmount, quantity}]`, `expiresAt` and
  `checkoutUrl`, and optionally `deliveryAmount`, `regularAmount`, `region`, `inclusions` and `kind`. Refuse with `409`
  and `{"error"}` set to `ineligible`, `stale`, `out_of_stock` or `unknown_item`.
- **Accounts found by phone are never linked by that alone**, because people share phones. The customer opens the link,
  signs in and agrees, and the website then sends `registration` with the same `link` code. The code works once and for
  24 hours.
- **Changes** returns the same events as above. It is read once a day and whenever the owner asks, so an event that
  never arrived is found. Sending an event twice changes nothing.

If the website does not answer, no price is shown and no offer can be made. An old price is never used instead.

## Checking a connection

1. Send the sample events with a wrong signature. Each must be refused with `401`.
2. Quote an item, open the payment link, pay in the provider's test mode, and see the deal move to paid, then active.
3. Send the same events again, and in reverse order. The figures must not change.
4. Stop the website and try to quote. The app must refuse.
