# Load test

This page is written by `scripts/load-test.mjs`. Another run replaces it.

**Result: passed.**

50 people worked at the same time for 30 minutes, each with the live line open. Each went 10 times through one round: a customer writes, the person answers and puts a label on the customer. 100.0% of the messages were on the screen of the person who answers within 2 seconds after the server got them.

| | |
| --- | --- |
| Date | 2026-12-26 08:05 UTC |
| Commit | 9ec9f82 |
| Machine | Intel(R) Xeon(R) CPU E5-2695 v4 @ 2.10GHz, 36 threads, win32 10.0.28000 |
| Software | Node 26.12.1, PostgreSQL 18.7 |
| Free memory before the run | 24.1 of 31.9 GB |
| Other work on the machine before the run | 2% of the processor |

## From the server to the screen

In milliseconds. The clock starts when the server receives the message and stops when the screen has it.

| Wait | Measured | p50 | p95 | p99 | Longest |
| --- | ---: | ---: | ---: | ---: | ---: |
| To the person who answers | 500 | 921 | 1,534 | 1,735 | 1,821 |
| To everyone else who saw the new customer in the shared queue | 12,250 | 813 | 1,365 | 1,596 | 2,268 |
| Drawn on the page of 2 real browsers | 510 | 854 | 1,415 | 1,650 | 2,324 |
| From sending a reply to the message server having it | 500 | 1,214 | 2,082 | 2,376 | 2,549 |
| From “delivered” at the message server to the screen | 500 | 708 | 1,375 | 2,004 | 2,384 |

## Lost and doubled

Every message is looked up in the database, on the screens and at the message server. A reply also counts as lost when the screen never shows it as delivered.

|  | Expected | Lost | Doubled |
| --- | ---: | ---: | ---: |
| Customer messages | 500 | 0 | 0 |
| Replies | 500 | 0 | 0 |
| Labels | 500 | 0 | 0 |

275 of the reports from the message server were sent twice on purpose. 1 message came through catch-up instead of a report. Jobs left over at the end: 0.

## Requests

| Request | Count | p50 | p95 | Longest |
| --- | ---: | ---: | ---: | ---: |
| `GET /api/inbox` | 37,543 | 325 | 589 | 1,109 |
| `GET /api/live/counts` | 30,780 | 362 | 609 | 1,263 |
| `GET /api/conversations/[id]` | 29,899 | 388 | 661 | 1,301 |
| `GET /api/contacts/[id]/matches` | 6,818 | 53 | 263 | 561 |
| `GET /api/workspace` | 6,763 | 125 | 626 | 942 |
| `GET /api/labels` | 6,763 | 38 | 245 | 539 |
| `POST /api/conversations/[id]/presence` | 4,975 | 18 | 399 | 926 |
| `POST /api/live/seen` | 3,570 | 194 | 482 | 762 |
| `POST /api/webhooks/chatwoot/[id]` | 3,025 | 50 | 406 | 746 |
| `GET /api/conversations/[id]/presence` | 1,376 | 22 | 383 | 586 |
| `POST /api/workspace` | 1,000 | 61 | 442 | 666 |
| `POST /api/contacts/[id]` | 500 | 138 | 523 | 664 |

133,012 requests, 4,434 a minute. The busiest person made 201 in one minute, and the server allows 600.

No request failed. Live lines that the server renewed after ten minutes, as it always does: 150. Broken before that: 0. Sign-ins refused because too many came from the office's one address: 0 of 50 tries.

## Memory, processor and database

|  | At the start | At the end | Most |
| --- | ---: | ---: | ---: |
| App, MB | 235 | 296 | 473 |
| Worker, MB | 142 | 150 | 152 |
| Database connections | 18 | 37 | 39 |
| Of these at work at one moment | 0 | 2 | 20 |
| Of these waiting for a lock | 0 | 0 | 10 |

The app used 0.42 processor cores on average and the worker 0.01. The whole machine was 9% busy, with 22.2 GB of memory free at the least. The database accepts 100 connections. The test itself was held up for at most 59 ms, which counts in every wait above.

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

It makes a database, builds and starts the app and the worker, runs for half an hour, writes this page and removes what it made. `npm run test:load -- short` takes about two minutes after the build and leaves this page alone. Settings follow as words: `people=50 minutes=30 rounds=10 customers=2000 browsers=2`, and `built` uses the last build again.
