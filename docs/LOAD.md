# Load test

This page is written by `scripts/load-test.mjs`. Another run replaces it.

**Result: passed.** This is a first look, because other work shared the machine. The final run is made again on a quiet one.

50 people worked at the same time for 30 minutes, each with the live line open. Each went 10 times through one round: a customer writes, the person answers and puts a label on the customer. 99.6% of the messages were on the screen of the person who answers within 2 seconds after the server got them.

| | |
| --- | --- |
| Date | 2026-12-26 06:21 UTC |
| Commit | 30c9dea |
| Machine | Intel(R) Xeon(R) CPU E5-2695 v4 @ 2.10GHz, 36 threads, win32 10.0.28000 |
| Software | Node 26.12.1, PostgreSQL 18.7 |
| Free memory before the run | 14.5 of 31.9 GB |
| Other work on the machine before the run | 21% of the processor |

## From the server to the screen

In milliseconds. The clock starts when the server receives the message and stops when the screen has it.

| Wait | Measured | p50 | p95 | p99 | Longest |
| --- | ---: | ---: | ---: | ---: | ---: |
| To the person who answers | 500 | 903 | 1,631 | 1,932 | 2,860 |
| To everyone else who saw the new customer in the shared queue | 12,229 | 901 | 1,495 | 1,835 | 2,393 |
| Drawn on the page of 2 real browsers | 507 | 971 | 1,574 | 1,903 | 2,512 |
| From sending a reply to the message server having it | 500 | 1,232 | 2,137 | 2,412 | 2,620 |
| From “delivered” at the message server to the screen | 500 | 766 | 1,643 | 2,361 | 2,709 |

## Lost and doubled

Every message is looked up in the database, on the screens and at the message server.

|  | Expected | Lost | Doubled |
| --- | ---: | ---: | ---: |
| Customer messages | 500 | 0 | 0 |
| Replies | 500 | 0 | 0 |
| Labels | 500 | 0 | 0 |

275 of the reports from the message server were sent twice on purpose. 2 messages came through catch-up instead of a report. Jobs left over at the end: 0.

## Requests

| Request | Count | p50 | p95 | Longest |
| --- | ---: | ---: | ---: | ---: |
| `GET /api/inbox` | 36,650 | 373 | 680 | 1,684 |
| `GET /api/live/counts` | 29,789 | 414 | 719 | 1,707 |
| `GET /api/conversations/[id]` | 28,557 | 441 | 769 | 1,740 |
| `GET /api/contacts/[id]/matches` | 6,920 | 64 | 408 | 1,095 |
| `GET /api/workspace` | 6,861 | 149 | 681 | 1,645 |
| `GET /api/labels` | 6,861 | 51 | 390 | 1,056 |
| `POST /api/conversations/[id]/presence` | 4,977 | 20 | 477 | 1,262 |
| `POST /api/live/seen` | 3,596 | 283 | 692 | 1,032 |
| `POST /api/webhooks/chatwoot/[id]` | 3,025 | 81 | 478 | 1,440 |
| `GET /api/conversations/[id]/presence` | 1,415 | 112 | 468 | 1,026 |
| `POST /api/workspace` | 1,000 | 87 | 546 | 1,133 |
| `POST /api/contacts/[id]` | 500 | 191 | 603 | 908 |

130,151 requests, 4,338 a minute. The busiest person made 168 in one minute, and the server allows 600.

No request failed. Live lines that the server renewed after ten minutes, as it always does: 150. Broken before that: 0. Sign-ins refused because too many came from the office's one address: 0 of 50 tries.

## Memory, processor and database

|  | At the start | At the end | Most |
| --- | ---: | ---: | ---: |
| App, MB | 173 | 302 | 483 |
| Worker, MB | 152 | 160 | 162 |
| Database connections | 25 | 37 | 40 |
| Of these at work at one moment | 0 | 0 | 16 |
| Of these waiting for a lock | 0 | 0 | 4 |

The app used 0.43 processor cores on average and the worker 0.01. The whole machine was 23% busy, with 13.0 GB of memory free at the least. The database accepts 100 connections. The test itself was held up for at most 59 ms, which counts in every wait above.

## What is real here and what is not

- Real: the production build of the app, the worker, PostgreSQL, sign-in, permissions, and every request that a person's screen makes.
- The people are programs. They send the requests of the app's own screens, hold the live line, reload when something changes, and say when they write. They do not draw anything. 2 of them also had the app open in a real Chromium, which gives the drawn figure.
- Every second message comes from a new customer, whom all people see in the shared queue until one takes the chat. The other half are customers who write again. Sharing chats out by itself is off.
- The business already had 2,000 customers with ten messages each.
- The message server is a stand-in on the same machine. It signs its reports like the real one and gives four for each reply. WhatsApp, the internet, the proxy and HTTPS are not part of this.
- Everything runs on one machine, so the people take processor time from the server.
- Phones and laptops of real people have not been tried.

## Run it again

On a machine with a PostgreSQL that is only for tests, after setting the three variables in [POSTGRES.md](POSTGRES.md):

```bash
npm run test:load
```

It makes a database, builds and starts the app and the worker, runs for half an hour, writes this page and removes what it made. `npm run test:load -- short` takes about a minute after the build and leaves this page alone. Settings follow as words: `people=50 minutes=30 rounds=10 customers=2000 browsers=2`, and `built` uses the last build again.
