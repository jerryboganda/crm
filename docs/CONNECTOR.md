# Connecting a business website

This page is for the people who build a client's website. It explains how that website and the sales workspace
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
| `registration` | A customer signed in and agreed to be linked | `account.id`, `account.hint`, `link`; optional `visit` |
| `checkout` | The customer opened the checkout | `ref`, optional `orderId`, `amount`, `currency`, `visit` |
| `payment` | Money has settled | `orderId`, `amount`, `currency`, and `ref` or `parentOrderId`; optional `kind`, `items`, `accessUntil`, `visit`, `browser` |
| `activation` | Access is on. For goods, `fulfilment` means the same: delivered | `orderId`, optional `accessUntil` |
| `refund` | Money went back, in part or in full | `orderId`, `refundId`, `amount`, `currency` |
| `dispatch` | Goods have left | `orderId`, optional `carrier`, `tracking` |
| `expiry` | Access has ended | `orderId` |
| `catalogue` | The price list changed: an item was added, hidden or altered | none |

Send `catalogue` after any change to what `GET /offers` answers. It carries no prices. This app reads the whole list
again, so a late or repeated copy can never bring an old price back, and a burst of changes is read once. Open screens
show the new figures without being loaded again. An offer that was not sent yet ends when its item's public price moves.
Without this event the list is read once a day.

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

- `visit` says how the customer came to the website: `address`, the full address of the page they landed on, and
  optional `occurredAt`, when that was. Keep the address of the first page of a visit with its link tags (`utm_source`,
  `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`), click ids (`gclid`, `fbclid`, `ttclid`) and ad ids
  (`campaign_id`, `adset_id`, `ad_id`), and send it unchanged. Only these are stored, never the rest of the query. The
  reports use it to follow an order back to its ad. A visit that cannot be read is left out and stops nothing.
  Send `occurredAt` whenever you know it. Without it the same address counts once for a customer, on the day it was
  first reported, so a second click on the same link months later is not seen.
- `browser` describes the browser that paid. Send it only when the business chose under **Settings → Sales reported to
  Meta** that this app reports its website's sales. Otherwise it is thrown away on arrival. `address` is the page of
  the purchase, of which the query is dropped, and `userAgent` is the browser's own description. Both are required.
  Optional are `ip`, the cookies `fbc` and `fbp` of the Meta Pixel, and `adsConsent`, `true` or `false`, what the
  visitor answered about advertising. It is deleted once Meta has answered, and after two days at the latest. A
  `browser` that cannot be read is left out and stops nothing.
- Only one side may report a purchase to Meta. When this app does, take `Purchase` out of the website's own
  Conversions API. A Pixel in the browser may stay if it sends
  `fbq('track', 'Purchase', { value, currency }, { eventID: orderId })`, because Meta counts the same event name and ID
  within 48 hours once. When a payment confirmed in a chat reaches the website, for example with `order.changed`, the
  website must not report that sale. Meta does not recognise the two as one.
- When a customer comes from an offer page of this app, its link tags are passed on in the address of the checkout.

Valid examples of every event are in [connector-events.json](connector-events.json). A test checks them.

## Calls this app makes to the website

The base address must be `https` on the public internet. Each call carries `x-request-time` and
`x-request-signature`, the hex HMAC-SHA256 of `<time>.<METHOD>.<path and query>.<raw body>` with the same key. Refuse
calls older than five minutes. Answer in JSON within ten seconds. Redirects are not followed.

| Call | Body or query | Answer |
|---|---|---|
| `GET /offers` | `account`, `country`, `cursor`, all optional | `{"offers": [...], "next"}` |
| `POST /quotes` | `ref`, `account`, `items[{id, quantity}]`, `returnUrl` | The price, its lines, `expiresAt` and `checkoutUrl` |
| `POST /accounts/find` | `phone` or `email` | `{"accounts": [{"id", "hint"}]}` with masked hints |
| `POST /accounts/link` | `link`, optional `account` | `{"url"}` of a page where the customer signs in and agrees |
| `GET /changes` | `cursor`, absent the first time | `{"events": [...], "cursor", "more"}`, oldest first |

- **Long lists** come in pages of at most 200. While more follow, answer `next`, and this app asks again with that
  value as `cursor`. Leave `next` out on the last page. Nothing is retired until the last page was read, and at most 50
  pages are read.
- **One account's price** is shown to staff beside what everybody else pays. It never changes the public list.
- **Before an offer is sent** this app sends `POST /quotes` again with the same `ref` and items. Answer with the same
  price while it holds, or `409` with `stale`. When the website does not answer, the offer is not sent.
- **Offers** have `id`, `name`, `amount`, `currency`, and optionally `regularAmount`, `region`, `inclusions`, `kind`,
  `stock`, `needsDispatch`, `eligible`, `reason` and `validUntil`. Decide eligibility on the website, for the given
  account. Without an account, list what anyone may buy. `attributes`, `validFor` and `links` say what the item is
  like, as [described below](#what-an-item-is-like).
- **Quotes** answer with `amount`, `currency`, `items[{id, name, unitAmount, quantity}]`, `expiresAt` and
  `checkoutUrl`, and optionally `deliveryAmount`, `regularAmount`, `region`, `inclusions` and `kind`. Refuse with `409`
  and `{"error"}` set to `ineligible`, `stale`, `out_of_stock` or `unknown_item`.
- **Accounts found by phone are never linked by that alone**, because people share phones. The customer opens the link,
  signs in and agrees, and the website then sends `registration` with the same `link` code. The code works once and for
  24 hours.
- **Changes** returns the same events as above. It is read once a day and whenever the owner asks, so an event that
  never arrived is found. Sending an event twice changes nothing.

If the website does not answer, no price is shown and no offer can be made. An old price is never used instead.

### What an item is like

An offer may carry three more fields. All are optional, and a website that sends none of them works as before.

```json
{
  "id": "RENT-1",
  "name": "Road bike rental",
  "amount": 4000,
  "currency": "GBP",
  "attributes": { "made_for": ["Road bike", "Touring bike"], "shortest_rider_in_cm": 165 },
  "validFor": "P3M",
  "links": { "en": "https://shop.example/road", "ar": "https://shop.example/ar/road" }
}
```

- **`attributes`** holds values by the key of each attribute. The business makes the attributes and sees each key in
  Settings, Product attributes. A text is a string, a number is a number and a date is `YYYY-MM-DD`. A choice is one
  value or a list of values, because one item can suit several. Name a choice by the value it was first given, or by its
  present name in either language. A key the business does not have is ignored.
- **`validFor`** says how long the item lasts once it is bought: a whole number of days, weeks, months or years, as in
  `P90D`, `P12W`, `P3M` and `P1Y`, or `unlimited`. `validUntil` is another thing, the time the price ends.
- **`links`** holds the page your team may send to a customer, for English and for Arabic. Each starts with `https://`.

A variant with an `id` of its own is an offer of its own, with its own details. What you send cannot be changed in the
app. What you leave out stays as it is there, and the owner can fill it in. Send `null` for one value to empty it. A
value that does not fit leaves the earlier one in place and never hides the item or its price. The next daily
comparison reports it under Sales, Payments to review, with the item and the key.

## Checking a connection

1. Send the sample events with a wrong signature. Each must be refused with `401`.
2. Quote an item, open the payment link, pay in the provider's test mode, and see the deal move to paid, then active.
3. Send the same events again, and in reverse order. The figures must not change.
4. Stop the website and try to quote. The app must refuse.
