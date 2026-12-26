# Load test

This page is written by `scripts/load-test.mjs`. Another run replaces it.

**Result: passed.** Other work shared the machine, so this is a first look and not the final run.

50 people worked at the same time for 30 minutes, each with the live line open. Each went 10 times through one round: a customer writes, the person answers and puts a label on the customer. 98.8% of the messages were on the screen of the person who answers within 2 seconds after the server got them.

| | |
| --- | --- |
| Date | 2026-12-26 07:03 UTC |
| Commit | 73ddeeb |
| Machine | Intel(R) Xeon(R) CPU E5-2695 v4 @ 2.10GHz, 36 threads, win32 10.0.28000 |
| Software | Node 26.12.1, PostgreSQL 18.7 |
| Free memory before the run | 17.1 of 31.9 GB |
| Other work on the machine before the run | 10% of the processor |

## From the server to the screen

In milliseconds. The clock starts when the server receives the message and stops when the screen has it.

| Wait | Measured | p50 | p95 | p99 | Longest |
| --- | ---: | ---: | ---: | ---: | ---: |
| To the person who answers | 500 | 905 | 1,676 | 2,012 | 2,836 |
| To everyone else who saw the new customer in the shared queue | 12,244 | 865 | 1,479 | 1,737 | 2,225 |
| Drawn on the page of 2 real browsers | 510 | 909 | 1,507 | 1,725 | 2,177 |
| From sending a reply to the message server having it | 500 | 1,184 | 2,158 | 2,407 | 2,708 |
| From “delivered” at the message server to the screen | 500 | 789 | 1,646 | 2,287 | 2,612 |

## Lost and doubled

Every message is looked up in the database, on the screens and at the message server. A reply also counts as lost when the screen never shows it as delivered.

|  | Expected | Lost | Doubled |
| --- | ---: | ---: | ---: |
| Customer messages | 500 | 0 | 0 |
| Replies | 500 | 0 | 0 |
| Labels | 500 | 0 | 0 |

275 of the reports from the message server were sent twice on purpose. 2 messages came through catch-up instead of a report. Jobs left over at the end: 0.

## Requests

| Request | Count | p50 | p95 | Longest |
| --- | ---: | ---: | ---: | ---: |
| `GET /api/inbox` | 36,738 | 357 | 682 | 1,471 |
| `GET /api/live/counts` | 29,921 | 397 | 718 | 1,531 |
| `GET /api/conversations/[id]` | 29,016 | 434 | 783 | 1,579 |
| `GET /api/contacts/[id]/matches` | 6,920 | 67 | 415 | 1,225 |
| `GET /api/workspace` | 6,817 | 152 | 690 | 1,641 |
| `GET /api/labels` | 6,817 | 52 | 388 | 1,227 |
| `POST /api/conversations/[id]/presence` | 4,994 | 21 | 473 | 1,076 |
| `POST /api/live/seen` | 3,632 | 271 | 615 | 1,196 |
| `POST /api/webhooks/chatwoot/[id]` | 3,025 | 94 | 497 | 1,627 |
| `GET /api/conversations/[id]/presence` | 1,418 | 113 | 466 | 1,082 |
| `POST /api/workspace` | 1,000 | 81 | 527 | 1,163 |
| `POST /api/contacts/[id]` | 500 | 191 | 565 | 999 |

130,798 requests, 4,360 a minute. The busiest person made 195 in one minute, and the server allows 600.

No request failed. Live lines that the server renewed after ten minutes, as it always does: 150. Broken before that: 0. Sign-ins refused because too many came from the office's one address: 0 of 50 tries.

## Memory, processor and database

|  | At the start | At the end | Most |
| --- | ---: | ---: | ---: |
| App, MB | 246 | 311 | 475 |
| Worker, MB | 151 | 159 | 161 |
| Database connections | 22 | 37 | 39 |
| Of these at work at one moment | 0 | 7 | 20 |
| Of these waiting for a lock | 0 | 0 | 6 |

The app used 0.43 processor cores on average and the worker 0.01. The whole machine was 26% busy, with 7.4 GB of memory free at the least. The database accepts 100 connections. The test itself was held up for at most 68 ms, which counts in every wait above.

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
