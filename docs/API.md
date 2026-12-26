# Client API and updates

This is for a business that wants its own systems to read its records here, or to hear when they change. An owner
sets both up under **Settings, Developer access**. A business website that sells through this product uses
`docs/CONNECTOR.md` instead.

## Keys

- A key belongs to one business and can do only what the owner ticked.
- It is shown once. The database holds a SHA-256 digest of it.
- It ends after 30, 90 or 365 days, or when the owner revokes it. Revoking works on the next request.
- What a key reads is listed for the owner under **Settings → Who looked at what**, by the name of the key.
- Send it as `Authorization: Bearer <key>`. Keep it on a server. Never put it in a web page or an app.

| Permission | Allows |
|---|---|
| `contacts:read` | `GET /api/v1/contacts`, `GET /api/v1/contacts/{id}` |
| `conversations:read` | `GET /api/v1/conversations`, `GET /api/v1/conversations/{id}`. Never the message text |
| `opportunities:read` | `GET /api/v1/opportunities`, `GET /api/v1/opportunities/{id}` |
| `orders:read` | `GET /api/v1/orders`, `GET /api/v1/orders/{reference}` |
| `catalogue:read` | `GET /api/v1/catalogue`, `GET /api/v1/catalogue/{sku}` |
| `catalogue:write` | `PUT /api/v1/catalogue/{sku}` |

## For tools

`GET /api/v1/openapi.json` describes every call, field and answer in OpenAPI 3.1. It needs no key. It is built from
the rules the server itself applies, and the tests hold real answers against it.

## Reading

A list answers `{ "data": [...], "next": "..." }`, oldest first. Pass `next` back as `after` for the following page.
`next` is `null` on the last page. `limit` is 1 to 100 and starts at 50. Encode an id that holds other characters
than letters and digits, as in `/catalogue/TEA%20100%25`.

Amounts are whole numbers in the smallest unit of their currency: `900` with `GBP` is £9.00.

A contact with `"erased": true` was removed at the request of the owner. Delete your copy.

`mergedInto` on a contact is `null`, or the id of the contact that staff merged it into. Its conversations then belong to
that one. `contact.changed` is sent for both. Staff can undo a merge, and then the field is `null` again.

An opportunity says where it stands twice. `stage` is one of eight fixed words, so build on that one. `stageName` holds
the name this business gave the stage, as `{ "en": "...", "ar": "..." }`. The business can change it at any time, and
several stages can share one `stage`.

`fields` on a contact holds what the business keeps about its customers, under the key of each field. The owner sees
the key when editing the field under **Settings, Customer fields**. It does not change when the field gets a new name.

```
"timeZone": "Africa/Cairo",
"fields": { "bike_type": "City bike", "height_in_cm": 172.5, "next_service": "2027-03-09" }
```

A choice is the value it was first given, a number is a number, and a date is `YYYY-MM-DD`. A field without a value is
left out, so expect any key to be missing.

`profession` is deprecated. It repeats `fields.profession` for programs written before businesses had fields of their
own, and is `null` where there is no such field. Read `fields` instead.

An item in the catalogue says what it is like under `attributes`, by the key the owner sees in **Settings, Product
attributes**. A choice is always a list, because one item can suit several. `validFor` says how long the item lasts once
bought, as `P90D`, `P12W`, `P3M`, `P1Y` or `unlimited`, and `links` holds its approved page in each language. These
two are `null` while nobody has filled them in, and an attribute without a value is left out.

```
"attributes": { "made_for": ["Road bike"], "shortest_rider_in_cm": 165 },
"validFor": "P3M",
"links": { "en": "https://shop.example/road", "ar": null }
```

## Writing the catalogue

```
PUT /api/v1/catalogue/TEA-1
{ "name": "Whole leaf", "amount": 900, "currency": "GBP", "stock": 4, "active": true }
```

The body says what the item should be, so sending it twice changes nothing the second time. Leave `stock` out to
keep the present count, or send `null` to stop counting. An item that comes from the connected website is changed
there, and answers 409 here.

`attributes`, `validFor` and `links` are optional here too. Each value you leave out stays as it is, and `null` empties
it. One value that does not fit refuses the whole call, and `about` in the answer names its key.

The catalogue names whoever made the key as the person behind each item that it writes.

## Errors

The body is `{ "error": "<code>" }`. Where one value is to blame, `about` names it.

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid` | A field is missing or has the wrong form |
| 401 | `keyInvalid` | The key is unknown, revoked or past its date |
| 403 | `suspended` | The business is suspended. Nothing is lost, and the same key works again once it is restored |
| 403 | `scopeMissing` | The key may not do this |
| 404 | `missing` | No such record in this business |
| 409 | `managedOnSite` | The connected website owns this item |
| 422 | `currencyOther` | The price is not in the currency of the business |
| 422 | `attributeUnknown` | The business has no attribute with the key in `about` |
| 422 | `attributeValue` | The value for the key in `about` does not fit that attribute |
| 429 | `tooMany` | More than 600 requests in a minute for the business. Wait, then try again |

## Updates to your address

We send a `POST` when a record changes:

```
x-event-id: 0b7c…
x-event-time: 1766500000
x-event-signature: 5f2c…
{ "id": "0b7c…", "event": "order.changed", "changedAt": "2026-01-02T10:00:00Z", "data": { … } }
```

`data` has the same form as the API gives. The events are `contact.changed`, `conversation.changed`,
`opportunity.changed` and `order.changed`. A test sends `test` without `data`.

1. **Check it is ours.** Compute HMAC-SHA256 of `<x-event-time>.<raw body>` with your signing secret, in lower-case
   hex. It must equal one of the comma-separated values in `x-event-signature`. Compare in constant time.
2. **Refuse old ones.** Reject a time more than five minutes from yours.
3. **Expect repeats.** The same `x-event-id` can arrive twice. Handle it once.
4. **Answer 2xx quickly.** Any other answer is tried again, eight times over about an hour and a half. Each try
   reads the record again, so a late one carries what is true at that moment. Order is not guaranteed.

An answer of 410 stops the address at once. Ten changes given up in a row stop it too. The owners see that on Today, and get an email where the server sends mail.
After a new signing secret, both secrets sign for one day.

## Addresses outside this API

These need no key, and a client's program has no use for them. They are listed so that nobody mistakes them for part of
the API.

| Address | Who calls it | Proof |
|---|---|---|
| `POST /api/meta/data-deletion` | Meta, when someone asks it to have their data deleted. Answers `url` and `confirmation_code` | `signed_request`, HMAC-SHA256 with the app secret |
| `POST /api/meta/deauthorize` | Meta, when someone removes the app | The same |
| `GET` and `POST /api/webhooks/meta` | Meta, for messages to Pages and Instagram accounts, for adverts, links and stories behind them, and for events about WhatsApp accounts. Messages go on to the message server once. A 503 asks Meta to send again | A verify token, then `x-hub-signature-256` |
| `POST /api/unsubscribe/{token}` | A mail program's own unsubscribe button. No cookie, no question, no redirect | The token in the address |
