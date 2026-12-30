# What it costs to run

Prices change, so this page names who charges, for what, and where to read the figure. Only amounts measured here are given as numbers.

## Measured on the private rehearsal, 23 December 2026

24 small businesses with 122 messages in all, on one server. This shows the floor, not the use of busy clients.

| Part | In use | Limit in the recipe |
| --- | --- | --- |
| App, worker and keeper | 0.3 GB memory | 1.7 GB |
| Main database | 0.1 GB memory, 14 MB of data | 1 GB |
| Message server with its database and Redis | 1.2 GB memory, 21 MB of data | 2.7 GB |
| File store | 0.2 GB memory | 0.5 GB |
| All of it | About 1.7 GB memory | About 6 GB |
| Program images on disk | About 6 GB, plus 3 GB for each earlier version kept | |
| Encrypted backups | 9 MB for eight copies | |

The worker was stopped for a drill at the moment of reading, so its share is an estimate. Building a new version needs up to 4 GB more memory for about ten minutes.

[SUPPLY.md](SUPPLY.md) puts every fee in one table, once, each month or by use, and says who pays it. [PAID_SERVICES.md](PAID_SERVICES.md) names each outside service, with a place for the owner's approval. WhatsApp calls that staff place are charged by Meta; [the call page](CALL_CENTRE.md) says where its prices are.

## What you pay as the operator

| Cost | Grows with | Where to read the price |
| --- | --- | --- |
| Server | Clients and messages | Your hosting account |
| Backup space outside the server | Files, times the days kept | The storage account you choose |
| Account and alert emails | Sign-ups and alerts | The mail provider you choose |
| Card fees on subscriptions | What clients pay you | Your Stripe account, Pricing |
| Domain and certificates | Nothing | Cloudflare and Let's Encrypt |

Enter these amounts in the service console. It then sets them beside what clients pay, by card or by an agreed plan.

## What each client pays directly

| Cost | Paid to | Limit |
| --- | --- | --- |
| WhatsApp templates and messages | Meta, on the client's own account | A monthly limit under **Message costs**. At the limit paid follow-ups wait for room, up to three days, and replies go on. Meta's billing settings hold the final limit |
| AI text and voice notes | The client's own AI provider | A monthly limit under **AI help**. Work stops when it is reached |
| A linked AI account (OpenCode) | The client's own OpenCode Console account | None here. Its use is kept apart from our monthly limits and plan AI calls; the credits or Go limits of the client's OpenCode account apply. Spending shown is what OpenCode reports |
| Card fees on their own sales | Their payment provider | None here. That money never passes through this product |

## Limits that hold costs down

- Each plan has an allowance for seats, channels, messages, AI and files. Paid excess is off until the owner sets a most-to-spend amount.
- Each container has a fixed share of processor and memory, so this product cannot take what neighbours need.
- One client gets at most four of the worker's sixteen places.
- Automatic replies written within four seconds of each other go as one WhatsApp message. What a person sends is never joined.

## Counting WhatsApp messages

The app counts a message when its delivery is reported, never twice. No price is written into the program. Each client copies its provider's price list, with the day it starts, and the price of the day of delivery applies.

What the count cannot know, and why an invoice may differ:

- Chatwoot passes on no price and no charge from Meta. The kind of a message comes from its template. Whether it was free comes from the rules: sent from the phone app, or within a week of the first answer in a chat that an advert started.
- A message sent through the same number by another program is not seen here.
- A delivery reported around midnight at the end of a month can fall on the other side for the provider.
- Volume discounts are not worked out. Enter the lower price with its day when it applies.

The monthly comparison names what fits beside each line that differs. A client settles an invoice once every difference has a reason. Today keeps asking for last month until each number that cost something stands on a settled invoice.

## Before you set prices

Run the first two pilots for a month, then read real use per client in the service console. A price chosen before that is a guess.
