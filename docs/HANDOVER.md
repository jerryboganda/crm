# Handing the service over

For the owner who receives the service, and for a technical team that has never spoken to its builder. The parts marked **For the owner** need no technical knowledge.

**State on 26 December 2026.** The code, its tests and its documents are here. The people, accounts and approvals are not. No client uses the service, no real channel has carried a message, and only the builder has installed it on a server, in an earlier version. [What is open](#what-is-open) names each point.

## For the owner: where to start

1. Read [what is supplied and who holds what](SUPPLY.md) and fill in the empty cells in a private copy.
2. Read [what can cost money](PAID_SERVICES.md). Nothing is ordered until you have signed a line there.
3. Go through [the accounts and keys](#accounts-and-keys-to-hand-over) with the person who hands over. Sit together, and change each password yourself.
4. Ask a lawyer to help with [the transfer of rights](RIGHTS_TRANSFER.md). Being given the files is not the same as being given rights to them.
5. Have a second team install the service from this page, without help. Until they have done it, you depend on the builder.
6. Train the first admin with [the training guide](guides/admin.en.md), also in [Arabic](guides/admin.ar.md).

[RELEASE.md](RELEASE.md) has the list for the day a real client joins.

## What is in the repository

The whole history is in git. Each commit says what a person could do after it.

| Folder | What it holds |
| --- | --- |
| `app/` | Screens, the words in both languages (`app/language.ts`), styles and the addresses programs call (`app/api`) |
| `src/` | The rules of the business: messages, offers, payments, follow-ups, reports, the AI agent, access |
| `migrations/` | The database, step by step. A step that has been used is never changed. A new step gets the next number |
| `scripts/` | Programs for the server and for development, listed below |
| `deploy/` | The recipe for one server: containers, settings, start and command scripts, an example for the proxy |
| `infra/` | A message server alone, for development |
| `tests/` | The automatic tests, and stand-ins for Meta, the message server, AI and Stripe |
| `public/` | Icons, and the part of the app that runs in the background of a phone |
| `docs/` | These documents, the guides, the software list and the table of requirements |
| `anti-slop/` | Records of the design check of each piece of work |
| `output/` | An early report as PDF, kept for the record |
| `.github/` | The checks that run on each change at GitHub |
| `.claude/` | Instructions for coding assistants. Not part of the service |

| Script | What it does |
| --- | --- |
| `worker.mjs` | Everything that happens later: replies, reminders, comparisons, mail |
| `ai-cli-server.mjs` | Runs the official command line programs of the AI providers for accounts that were linked by a sign-in |
| `keeper.mjs` | Backups, test restores, watching the server and telling the operator |
| `restore.mjs` | Brings one business back from a backup, or finishes the return of a whole server |
| `migrate-postgres.mjs` | Brings a database up to date |
| `prepare.mjs` | Creates logins and the file store when an installation starts |
| `operator.mjs` | Makes the first link, names operators, makes a password link |
| `phone-keys.mjs` | Makes the pair of keys for notifications |
| `demo.mjs`, `reset-demo.mjs` | A shop with invented data on your own computer |
| `test-postgres.mjs`, `test-production.mjs`, `test-verified-auth.mjs`, `chatwoot-smoke.mjs` | Larger tests, see below |
| `requirements.mjs`, `execution-register.mjs`, `project_report.py` | The table of requirements and the reports made from it |
| `schema.mjs` | Writes the list of tables from a real database |
| `notices.mjs` | Compares the licence notices with what is installed |
| `icons.mjs` | Draws the app icons |

The load test is `npm run test:load`. Its latest report is [LOAD.md](LOAD.md), and [POSTGRES.md](POSTGRES.md) says what it needs. `load-test.mjs` runs it, `load-person.mjs` is one person at work, and `load-report.mjs` writes the report.

Two things that were finished beside this work are part of the service too. An operator gives the service its name in both languages, its logo, colour and support address in the service console. Owners see who opened a customer, a conversation, a file or a list of names. That record holds numbers and no names, and lasts six months unless the owner chooses 1 to 24.

## The data

One PostgreSQL database holds every business. Each row carries the business it belongs to, and the database itself refuses rows of another business to the login the app uses. The message server has a database of its own.

- [SCHEMA.md](SCHEMA.md): every table and column. It is made from the database, and a test compares both.
- [ARCHITECTURE.md](ARCHITECTURE.md): what the tables mean and how the parts work together.
- [DATA.md](DATA.md): what is stored about people, where it goes and for how long.
- [API.md](API.md) and [CONNECTOR.md](CONNECTOR.md): how a client's website and programs connect.

Files that people send are in a private file store beside the database. The database holds only their names and places. A backup is whole only with both.

## How it runs

One server, one command, and containers with fixed limits. A reverse proxy stands in front and is not part of this recipe.

- [OPERATIONS.md](OPERATIONS.md): installing, updating by hand or [from GitHub](OPERATIONS.md#deploying-by-itself), watching, backups, keys and what to do when something stops.
- [PRODUCTION.md](PRODUCTION.md): every setting, and which update can be undone without a backup.
- [PROVIDERS.md](PROVIDERS.md): what Meta, mail, AI and Stripe need.
- [RUNBOOK_DISCONNECTED_INBOX.md](RUNBOOK_DISCONNECTED_INBOX.md): a channel without a connection, step by step. The steps are also [in Arabic](RUNBOOK_DISCONNECTED_INBOX.ar.md).

The recipe still uses the project's first name for its containers and storage. Leave it as it is on a running server: a new project name starts with empty storage.

## The tests

| Command | What it shows | What it needs |
| --- | --- | --- |
| `npm ci` | The exact packages are installed | Node 26.12.1, npm 11.20.0 |
| `npm run types`, `npm run format` | The code is consistent | |
| `node scripts/requirements.mjs check` | Every requirement has a line and its test exists | |
| `npm run build` | The app can be built | About 4 GB of free memory |
| `npm test` | Every rule and screen, on a small built-in database | Chromium: `npx playwright install chromium` |
| `npm run test:postgres` | The same rules on real PostgreSQL, with the restricted logins | [A test database](POSTGRES.md#disposable-integration-test) |
| `npm run test:production` | The built app with production settings | The same |
| `npm run test:verified-auth` | Sign-up and password help through email | |
| `npm run notices` | Writes the licence notices again after a package changed | |
| `npm run release:check` | Fails on purpose until an independent person has accepted each requirement | |

No test calls a real provider. [TEST_LOG.md](TEST_LOG.md) has the defects found and what was tested again. [DEVICE_TESTS.md](DEVICE_TESTS.md) is for real phones, and all its results are empty.

## When something is lost

| Lost | How it comes back | Tried? |
| --- | --- | --- |
| One business | [From a backup, beside the live database](OPERATIONS.md#one-business) | Yes, by the builder on a rehearsal server on 23 December 2026, and in automatic tests since |
| The whole server | [On a new one, from the last backup](OPERATIONS.md#the-whole-server) | Yes, by the builder on the same rehearsal server. With the present version, or on a second server: open |
| A bad update | [Back to the earlier version](OPERATIONS.md#upgrading-and-going-back), with or without the backup | The table says for each step which |
| A key | [What to replace](OPERATIONS.md#keys) | Partly |
| The backup password | It cannot come back, and neither can the backups | |

Without a store outside the server, a lost server takes its backups along. The recipe starts without one, and the console says so every day.

## Accounts and keys to hand over

Copy this table to a private place before you fill it in. Never write a password or a key into it. Those go from one password manager to the other.

After each line, the person who hands over tries to sign in once more. It has to fail.

| What | How it changes hands | Handed over by | Received by | Date |
| --- | --- | --- | --- | --- |
| Code host and this repository | Transfer the repository or copy it with its history. Then remove the old members and tokens | | | |
| Hosting account | Change the owner or open a new account and move the server | | | |
| Server login | Add the new key, sign in with it, then remove every old one | | | |
| Domain and DNS | Transfer at the registrar, then check who can change DNS | | | |
| Certificates | See who renews them, and when | | | |
| Reverse proxy or CDN | Change the owner. Check the addresses in `CRM_TRUSTED_PROXIES` | | | |
| The folder `env` on the server | Copy it into the new password manager. It holds every key of the server | | | |
| `CRM_CREDENTIAL_KEYS` | Add a new highest version and keep the old one | | | |
| `CRM_BACKUP_PASSWORD` and `CRM_BACKUP_SALT` | Set new ones, take a backup, test it, then delete the old copies | | | |
| Backup storage account | New access key, old one removed | | | |
| `AUTH_SECRET` | Replace it by [these steps](OPERATIONS.md#keys). Everyone signs in again | | | |
| `CRM_VAPID_PRIVATE_KEY` | Keep it, or make a new pair. A new one turns every phone off | | | |
| Operator accounts in the service console | Add the new operator, then remove the old one | | | |
| Message server console and its platform token | New administrator, new token in `env/app.env` | | | |
| Mail account, if used | New password in `env/app.env` | | | |
| Meta developer account and app | New administrators in the business portfolio, then a new app secret by [these steps](OPERATIONS.md#keys) | | | |
| Stripe account, if used | New owner, new key and webhook secret | | | |
| Outside watcher, if used | New owner and new address for its alarms | | | |
| Who takes the alerts | Choose the new person in the service console | | | |

Accounts of the businesses do not change hands here: their numbers at Meta, AI services, mailboxes and websites are theirs.

**For the owner: who controls what** stands in [SUPPLY.md](SUPPLY.md#who-controls-what), with a place for a second person beside each holder.

## Installing it without the builder

Do both parts. The first shows that the code is whole. The second gives you a service.

### Part one: on your own computer

1. Install git, Node 26.12.1 with npm 11.20.0, and PostgreSQL 18.
2. Make a new folder and copy the repository into it: `git clone <address> service`, then `cd service`.
3. Note the commit you test: `git rev-parse HEAD`.
4. Run `npm ci`.
5. Run `node scripts/requirements.mjs check`, `node scripts/notices.mjs check`, `npm run types` and `npm run format`. Each has to end without an error.
6. Run `npm run build`.
7. Run `npx playwright install chromium`, then `npm test`. This takes a long time on a small computer.
8. Prepare a test database by [these steps](POSTGRES.md#disposable-integration-test). Run `npm run test:postgres` and `npm run test:production`.
9. Look at it: `npm run bootstrap`, and in a second window `npm run demo:accounts`. Then follow [the walk through a sale](DEMO.md).

### Part two: on a new server

1. Have ready: a Linux server with Docker and its compose command, at least 6 GB of free memory and 40 GB of disk, a reverse proxy with certificates, two addresses that lead to it, and a store for backups somewhere else.
2. Follow [First installation](OPERATIONS.md#first-installation). `make-env.sh` writes new secrets, so nothing of the old installation is needed.
3. Rehearse first with `./up.sh staging <commit>`, which has its own addresses, mailbox and storage.
4. Open `/api/health` and `/api/health/work`.
5. Run `deployed.spec.ts` against the public address, by the first lines of that file.
6. Take a backup, then bring it back on a second empty server by [The whole server](OPERATIONS.md#the-whole-server).
7. Connect one test number and do [the live check](WHATSAPP_NUMBER.md#the-test-on-a-spare-number).

Write into the last table below what happened, also what failed.

## What was tried

**Part one, 26 December 2026.** The builder's side did it, not an independent team, and on the computer the service was built on: Windows 11, Node 26.12.1, npm 11.20.0, PostgreSQL 18.7 already installed. The repository was copied at commit `34be4fc` into an empty folder. Nothing had to be added or changed by hand.

| Step | Result |
| --- | --- |
| `npm ci` | 164 packages, no known weakness reported. 16 minutes, because other work kept the computer busy |
| `node scripts/requirements.mjs check` | Passed |
| `node scripts/notices.mjs check` | Passed: 227 packages and 9 images |
| `npm run types`, `npm run format` | Passed |
| `npm run build` | Built in 18 seconds |
| A part of `npm test`: notices, documents, guides, isolation, orders, return from a backup, upgrade from the last release | 49 passed |
| A second business that sets itself up on the screens, in both languages | 2 passed |
| PostgreSQL: every migration twice on an empty database, then `postgres.spec.ts` | 21 passed |
| PostgreSQL: `restore.spec.ts` | Its 12 tests were left out. They need `pg_dump`: name the folder of the PostgreSQL programs in `CRM_TEST_PG_BIN` |
| `npm run test:production`, `production.spec.ts` only | 2 passed |

Not done in this rehearsal: the whole of `npm test` and `npm run test:postgres`, a fresh PostgreSQL, a computer that had never seen the project, and step 9.

**Part two** was not possible there, because that computer has no Docker. The builder ran an earlier version from this recipe on 23 and 24 December 2026, first as a rehearsal and then at a public address. [The record](evidence/VERIFICATION.md) has the results: installing, going back a version, one business and then everything brought back from a backup, all with invented businesses. The work since then has not been tried in containers.

| Date | Who, and from which team | Part | Commit | What happened |
| --- | --- | --- | --- | --- |
| | | | | |

## What is open

- The present version in containers, and an installation on a new server by somebody who did not build it.
- A backup in a store outside the server, and a return from there.
- Every real channel, [approval](APPROVALS.md), AI service, phone and card account.
- The number of people who can work at the same time on the server that is used, and on real devices. 50 simulated people [passed on a quiet workstation](LOAD.md).
- The choice of a licence for Redis, a list of the system packages inside the images, and [the rest of the notices](../THIRD_PARTY_NOTICES.md#parts-that-ask-for-something).
- The terms: price, warranty, support and [rights](RIGHTS_TRANSFER.md). These documents promise none of them.
