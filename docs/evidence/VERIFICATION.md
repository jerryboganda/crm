# Local verification

## The authenticator is optional, 2026-12-24

The public service runs commit `6af0b32`. By the owner's decision (DEC-013) nobody has to set up an authenticator. Whoever turns it on in **Settings** needs a code at each sign-in, and can turn it off with the password and a code.

`npm test` had 228 passes, `npm run test:postgres` 211 and 10, `npm run test:verified-auth` 2, `npm run test:production` 2, and the three tests of `links.spec.ts` passed on PostgreSQL. On the public service a browser joined from a link, went straight to the business form, created a business, and opened and cancelled the authenticator step in the settings. That business was then closed and is erased on 2027-01-23. Turning the authenticator on and off was tested only in the fixtures.

## Sign-up order and missed alerts, 2026-12-24

On commit `97afca8`, two faults were corrected since the launch:

- The business form came before the authenticator step, so a new owner filled it in and was then stopped. The authenticator then came first, until it became optional. A request that gets no answer says so, instead of "Something went wrong".
- Something that happened after a page loaded and before its live stream opened stayed unseen for up to a minute. Continuous integration found this on `21a43e8`. The page now loads again when the stream opens. The test in `live-screens.spec.ts` holds the stream back, and failed before the correction.

`npm test` had 228 passes, `npm run test:postgres` 211 and 10, and `npm run test:verified-auth` 2. On the public service a browser joined from a link, met the authenticator step first and created a business. A website chat message sent while the stream was held back appeared 1.3 seconds after it opened. That business was then closed and is erased on 2027-01-23. `deployed.spec.ts` was not run again on this commit.

## Joining by link, 2026-12-24, build `0.1.0-links`

The owner chose links instead of a mail account. `links.spec.ts` runs against its own server without mail, on PostgreSQL. All three tests pass:

- An owner opens a business from a link, invites staff by link, and gives one of them a new password by link. Nobody registers without a link or with one made for another address.
- An address registered by someone else through one business's link shows no other business's invitations, owner approval or operator rights. Neither owner can change the password of a person who works in both.
- The operator makes links for new owners, passwords and lost authenticators. A newer link ends the older one.

The rehearsal server, on commit `3bdd793`, passed all five tests of `deployed.spec.ts` in 14.4 minutes, including the outage drill. That run used mail.

On commit `dd3d351`, `deployed.spec.ts` ran against the public service, through the CDN, with accounts opened from links. Four tests passed in 2.2 minutes: two businesses starting by themselves, a private picture, a payment and a refund counted once, and neither business seeing or reaching the other. The outage drill was skipped there, because it stops the service. A backup was restored into spare databases. Not done: a backup outside the server, and any real channel, payment, AI provider or client website.

The two made-up businesses of that run are still on the service.

## Milestone 11, 2026-12-24, build `0.1.0-handover`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. Facebook, Meta and the message server were stand-ins that follow the public documents.

| Command | Result |
| --- | --- |
| `npm test` | 225 passed, 9 skipped (they need PostgreSQL or an operator), 3 failed. All three were faults of the tests. They were corrected and passed when they ran again |
| `npm run test:postgres` | 211 passed, 7 skipped, 2 failed. One was among the three above and the other depended on which test's worker came first. Both were corrected and passed when their files ran again. The 10 billing tests ran on their own and passed |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `broadcasts.spec.ts`, `live-screens.spec.ts`: a broadcast reaches only customers whose agreement is recorded, after an owner approved that exact version. It can be paused or stopped, and each message is checked again just before it leaves.
- `channels.spec.ts`, `live-screens.spec.ts`: an owner connects WhatsApp by signing in with Facebook, and each way it can stop says what to do next.
- `interface.spec.ts`: on a slow line a press on a link shows that the page is coming, and one press on Send gives one reply. Offline, the draft stays. Pages were also checked at 200% zoom.
- `developers.spec.ts`: the API description matches what the API returns.
- `storage.spec.ts`: the table reference matches the migrations.
- `guides.spec.ts`: every screen word in the guides and the demo script is on the screen, and no document links to a missing file.
- [Delivery Gate](../../anti-slop/gate-m11-2026-12-24.md)

Not covered: the same list as milestone 10, Facebook's real sign-in, and five first-time staff.

## Milestone 10, 2026-12-23, build `0.1.0-launch`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, in CI on Linux, and on a private rehearsal on the owner's server. The rehearsal uses the launch recipe with its own certificate and mailbox, a real Chatwoot Community server and made-up businesses. It has no public address. No real provider, customer or payment was involved.

| Command | Result |
| --- | --- |
| `npm test` | 206 passed, 9 skipped (they need PostgreSQL or an operator) |
| `npm run test:postgres` | 197 passed, 6 skipped. The 10 billing tests ran on their own afterwards and passed |
| `npm run test:verified-auth` | 2 passed on the embedded database, 2 on PostgreSQL |
| `npm run test:production` | Production build compiled, 2 passed |
| `tests/deployed.spec.ts` on the rehearsal | 5 passed |
| `npm run types`, `npm run format` | Passed |

What `deployed.spec.ts` showed on the rehearsal:

- Two businesses signed up through real emails and authenticators, got separate message accounts, and each heard only its own website visitor.
- A picture from a visitor was copied to private storage. The other business got 404 with its own workspace and 403 with this one.
- One payment and one refund counted once, although each arrived twice. A wrong key was refused.
- Neither business could read the other through any list, search or record address.
- With the worker stopped, a message and a reply waited and each arrived once after it started. The operator got one email about the stop and one that named what works again.
- With the message server stopped, a reply waited and arrived once. With the app stopped, a visitor's message was missed by the webhook and collected afterwards, once.

Drills run by hand on the rehearsal:

| Drill | Result |
| --- | --- |
| One business loses its orders, refunds, messages and phone links | Brought back from the newest backup, identical. The other business did not change |
| Every message, order, customer and file is lost, in the app and in the message server | Both databases and the file came back identical in under two minutes. New sign-ups, messages and payments worked afterwards |
| The newest backup is cut short | Refused. Nothing was replaced |
| Going back to the release of milestone 9 on the newer database, then forward | Both worked. The older release put the test payment aside for review, because it lacks the clock fix below |
| The worker stops with a job due at 18:31 | "The worker stopped" was sent at 18:42 and "Work has waited more than 15 minutes" at 18:52. After the worker returned the job ran within 20 seconds, and the all-clear was sent at 19:02 |

Real faults found by the rehearsal and fixed:

- A shop whose clock ran 11 seconds behind had a genuine payment put aside for review.
- Recovering the whole server emptied the message server's database and then stopped, because the newer database tool writes what version 16 cannot read. Each server now gets its own version of the tool, every copy must come back whole before anything live goes, and the weekly test restore covers both databases.
- Recovery stopped when no file had ever been stored.
- Customers' files were fetched through the public address, although the message server is a neighbour.
- Settings files on the rehearsal could be read by other accounts of that server for about two minutes. The script now sets their permissions itself.
- The email about a recovery did not say what had recovered.

Not covered: a public address and certificate, a backup outside the server, a real mail provider, Meta, Stripe, a real client website, payment provider or AI provider, browsers other than Chromium, and people using screen readers. The server is short of memory, so nothing public was started. [Delivery Gate](../../anti-slop/gate-m10-2026-12-23.md)

## Milestone 9, 2026-12-23, build `0.1.0-reports-billing`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. Stripe, the client's own systems and the message server were stand-ins that follow the public documents. No real payment account was used.

| Command | Result |
| --- | --- |
| `npm test` | 192 passed, 9 skipped (they need PostgreSQL or an operator) |
| `npm run test:postgres` | 183 passed, 4 skipped (they need a server with its own worker), 2 failed. One was the fault described below. The other looked up a word that now also heads a menu group. Both were corrected and passed when their files ran again. The 10 billing tests run on their own afterwards and passed |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `reports.spec.ts`, `report-screens.spec.ts`: the reference figures give 20% conversion, 180 net and 3.0 return on a spend of 40. Each figure opens its own records. Currencies stay apart without a dated rate. Files are prepared by the worker, expire, and mask contact details unless the owner asks for them.
- `platform.spec.ts`, `billing-screens.spec.ts`: trial, seats, plan change with its cost first, renewal, failed payment, grace, recovery, invoice, refund, cancellation and return. Use is counted once, forecast and capped. Client sales and platform income do not touch each other.
- `developers.spec.ts`, `care-screens.spec.ts`: a key does only what it was given, over HTTP, until it is revoked. Updates are signed, retried, stopped and sent again.
- `care.spec.ts`: a busy business takes at most four places at a time. Support can hold one kind of work for one business. Alerts open and clear for each business. One customer or one whole business can be erased while the others stay, and every table is either in the owner's copy or named as left out.
- `isolation.spec.ts`: reports, files, plans, keys, updates, copies and closing stay inside one business.
- [Delivery Gate](../../anti-slop/gate-m9-2026-12-23.md)

Real faults found and fixed. An item code with a percent sign broke the client API, because the address was decoded twice. The service console was wider than a small phone while a business was closing. In Arabic, "Cancel" and "Revoke" were the same word. The previous milestone's run in CI showed that fast typing in the wording of a follow-up could move the caret.

Not covered: Stripe's own sandbox, a real advertising export, a load test on the deployed server, erasing on a real message server, and restoring a backup.

## Milestone 8, 2026-12-23, build `0.1.0-ai`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. AI services were stand-ins that follow each provider's public documents. No real model was called.

| Command | Result |
| --- | --- |
| `npm test` | 156 passed, 5 skipped (they need PostgreSQL), 2 failed. Both were corrected and passed when their files ran again: one test outran the background worker, and one found the fault described below |
| `npm run test:postgres` | 156 passed, 4 skipped (they need a server with its own worker), 1 failed. It looked for a phone number that had moved down the page, was corrected, and passed when run again |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `ai.spec.ts`: only an owner connects a service, it is tried first, and its key never comes back. Private addresses, plain HTTP and evaluation-only keys are refused. A draft takes its prices from the offer the app holds, names its sources, and sends nothing. An ended or disputed price asks for a person. Orders hidden in a chat cannot add a price, link or promise. Voice notes become editable words. A sent reply is compared with what was true when it left. A figure heard by a machine cannot count until someone listens. Findings count only after a supervisor decides, and checks count only after the model passes on confirmed answers. Lead priority shows its reasons and hides nobody. A slow, broken or used-up service stops nothing else.
- `ai-screens.spec.ts`: settings, approved answers, suggestions, voice notes, review and accuracy in English and Arabic, both themes. [Delivery Gate](../../anti-slop/gate-m8-2026-12-23.md)
- `isolation.spec.ts`: a prompt holds one business only, even when two share a service, buyer and SKU.
- `support.spec.ts`: a support visitor can neither read nor change AI settings, answers, drafts or reviews.

Two real faults were found and fixed. The previous milestone's run in CI showed that a goodbye from one screen could overtake the next hello, which hid a colleague who still had the chat open. The full run here showed that a finding taken back by a fresh check stayed on an open review page for up to a minute, because its removal was never announced.

Not covered: a real AI provider, real noisy audio, a bilingual person's confirmation of the labelled examples, browsers other than Chromium, and people using screen readers.

## Milestone 7, 2026-12-23, build `0.1.0-followups`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. The message server and client website were stand-ins.

| Command | Result |
| --- | --- |
| `npm test` | 139 passed, 3 skipped (they need PostgreSQL) |
| `npm run test:postgres` | 140 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | 2 passed |
| `npm run types`, `npm run format` | Passed |

- `outreach.spec.ts`: a planned message is shown as it will read, goes once and does not count as a human answer. A reply, stop request, sale, closed deal, closed chat or hold keeps it back, and the reason is stored. English and Arabic stop requests silence every chat with that person at once. Quiet hours and limits delay a message. After 24 hours only an approved template goes on WhatsApp, and without one a person gets a task that says why. A stale checkout gets one reminder after the website is asked again, and none when it does not answer. A closed chat is asked for a rating once, in the customer's language, and a low score alerts a supervisor. A check runs the real rules on real chats and sends nothing. Pausing a workflow, a channel or everything holds messages while staff still reply.
- `live-screens.spec.ts`: an owner sets up, checks, turns on, pauses and reads the history of follow-ups in English and Arabic. [Delivery Gate](../../anti-slop/gate-m7-2026-12-23.md)
- `isolation.spec.ts`: follow-up wording, planned messages, history and pauses of one business never show in another, and no action accepts another's chat, message or channel.
- `support.spec.ts`: a support visitor can neither read nor change follow-ups.

Not covered: a real channel, an approved template, a real payment provider, legal review of consent in each country, browsers other than Chromium, and people using screen readers.

## Milestone 5, 2026-12-23, build `0.1.0-sales`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. Client websites were stand-ins that follow [CONNECTOR.md](../CONNECTOR.md).

| Command | Result |
| --- | --- |
| `npm test` | 118 passed, 3 skipped because they need PostgreSQL |
| `npm run test:postgres` | 121 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `connector.spec.ts`: the published sample events are valid. Offers show the website's current price and eligibility for the chosen account, and nothing is quoted when it does not answer. A shared phone asks for a choice with masked hints. A link code works once. The checkout address carries only an opaque reference. The daily comparison adds what never arrived, once, and names what it cannot match. Private-network addresses are refused. No product code names a client.
- `orders.spec.ts`: only a signed event or a reviewed offline payment marks a sale paid. Refunds, renewals and top-ups settle once in any order. Late access alerts the seller. An offline payment that matches an online one waits for a decision. A shop sells, counts stock, dispatches and confirms delivery. The overview matches the orders behind it for every filter. Finance staff cannot find deals by customer.
- `sales-screens.spec.ts`: both kinds of business in English and Arabic, with the board, the review page, the payment page, the phone sheet and a finance user. [Delivery Gate](../../anti-slop/gate-m5-2026-12-23.md)
- `isolation.spec.ts`: sales, board, offers, repairs, accounts and payment pages of one business never show another's, and no sales action accepts another's order, payment or item.

Not covered: a real client website, a real payment provider, a real refund, a retailer pilot, browsers other than Chromium, and people using screen readers.

## Milestone 4, 2026-12-23, build `0.1.0-messaging`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only. The message server and Meta were stand-ins that follow the pinned Chatwoot source and Meta's public documents.

| Command | Result |
| --- | --- |
| `npm test` | 97 passed, 3 skipped because they need PostgreSQL |
| `npm run test:postgres` | 100 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 2 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `messaging.spec.ts`: a repeated webhook makes one message. A reply is sent once even when the answer is lost, and its state never moves backwards. The same refusal twice is seen twice. Missed webhooks are recovered through the scheduler. New chats go by presence, team, language and load, and wait visibly when everyone is away. A phone reply appears once without a staff name. A hand-over note and mention never reach the customer. The out-of-hours answer goes once and is not a human reply.
- `channels.spec.ts`: a number held by one business is refused to another, and removing one connection leaves the rest working. A past-chat import stores each message once and starts no alert, reply, assignment or report figure. A refusal by the owner is shown.
- `live-screens.spec.ts`: two people work one live conversation in English and Arabic, with files, a voice note, delivery states, a refusal, an unconfirmed reply, a hand-over, a stale draft and a closed reply window. [Delivery Gate](../../anti-slop/gate-m4-2026-12-23.md)
- `isolation.spec.ts`: a change in one business reaches no open screen of another. A person who works at both hears only the business they have open.
- `production.spec.ts`: live updates arrive through the production build without being held back, and stop when access ends.

Not covered: a deployed server, a live Chatwoot account, any real channel, a real phone, a real past-chat import, browsers other than Chromium, and people using screen readers.

## Milestone 3, 2026-12-23, build `0.1.0-workspaces`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only.

| Command | Result |
| --- | --- |
| `npm test` | 74 passed, 3 skipped because they need PostgreSQL |
| `npm run test:postgres` | 79 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 2 passed on the embedded database and 2 on PostgreSQL. The PostgreSQL run adds the operator command and console |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `workspaces.spec.ts`, `setup.spec.ts`: a repeated signup makes one business, two roles are invited once each, cancelled and expired invitations stop at once, and an owner finishes the setup guide in both languages, leaves midway and returns to the same step.
- `provisioning.spec.ts`, `jobs.spec.ts`: a failure injected at every request, before and after it takes effect, resumes without a duplicate account, team, inbox or webhook. The platform token reaches no client record or call.
- `branding.spec.ts`, `look.spec.ts`: one business changes its logo, colour, sender, language, currency, week and domain, and the other stays the same. A domain serves only its proven owner.
- `auth-verified.spec.ts`: replacing an authenticator signs out other devices and asks for a new one. An owner resets a colleague. An operator reset waits a day and stops when the person objects.
- `support.spec.ts`, `support-screens.spec.ts`: every workspace action is refused to support, access starts only after the owner approves, runs out, and leaves the open screen when it ends.
- `isolation.spec.ts`: two businesses share a buyer phone, order number and item code at different prices. Neither appears in the other's summary, inbox, search, customers, history, report, saved items or export, even for a person who works at both. Each payment key works only for its own business. Every tenant table is read without a filter and returns only its own rows. [Delivery Gate](../../anti-slop/gate-m3-2026-12-23.md)

Not covered: a deployed server, a real mail provider, a live Chatwoot account, real DNS and certificates for client domains, and people using screen readers.

## Milestone 2, 2026-12-23, build `0.1.0-interface`

Run on Windows with Node 26.12.1, Chromium and PostgreSQL 18.7 over loopback, with synthetic data only.

| Command | Result |
| --- | --- |
| `npm test` | 39 passed |
| `npm run test:postgres` | 41 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 1 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed |
| `npm run types`, `npm run format` | Passed |

- `interface.spec.ts`: two enquiries from one customer keep separate deadlines and stages through a reschedule, a stage change and a loss. A task on Today opens its chat, and the draft, reading position and selected conversation survive visits to Customers and Today and a reload. One login opens the same record on desktop and phone. A restricted agent is refused the direct conversation, customer, checkout and settings links, finds nothing in search, and cannot export sales or list files. Two people editing one customer see each other's values before saving. Four forced failures recover. A reply is sent at 200% zoom. The phone sheet opens and closes by dragging and by keyboard.
- `walkthrough.spec.ts`: every control in English light and Arabic dark, at five widths, with axe-core WCAG A and AA rules on each captured screen. [Delivery Gate](../../anti-slop/gate-m2-2026-12-23.md)
- `records.spec.ts`: a customer record joins channels, sales and profile without showing another person's work.

Not covered: a deployed server, a real mail provider, live Chatwoot callbacks, account linking, and people using screen readers.

## Milestone 1, 2026-12-23, build `0.1.0-core-repair`

Run on Windows with Node 26.12.1 and PostgreSQL 18.7 over loopback, with synthetic data only.

| Command | Result |
| --- | --- |
| `npm test` | 32 passed |
| `npm run test:postgres` | 34 passed. Migrations ran twice on a fresh database |
| `npm run test:verified-auth` | 1 passed on the embedded database |
| `npm run test:production` | Production build compiled, 2 passed against `next start` on PostgreSQL with a local mail receiver |
| `npm run types`, `npm run format` | Passed |

- `inbox.spec.ts`: counts equal the list they open past one page, longest wait first. Search covers name, phone in Arabic or Latin digits and verified email, within the reader's scope. Two opportunities for one buyer move independently. Currencies are not added together.
- `integrations.spec.ts`: a sealed key opens only for its own row. Each workspace rotates and stops its own signing key, and another workspace's key is refused.
- `guard.spec.ts`: refused reads, exports and changes reach the audit log of the targeted workspace. Limits hold under concurrent requests. Production rejects missing or development settings.
- `production.spec.ts`: policy headers with a fresh nonce, a page that still runs under them, bilingual verification mail, secure cookies, and a fourth quick password guess refused without blocking another address.
- `walkthrough.spec.ts`: every new control in English and Arabic at five widths. [Delivery Gate](../../anti-slop/gate-m1-2026-12-23.md)

Not covered: a deployed server, a real mail provider, live Chatwoot callbacks, screen readers and 200% zoom.

## Earlier build

`0.1.0-private-integrations` was exercised on Windows with Node 26.12.1, npm 11.20.0, Chromium 161.0.8219.4, native PostgreSQL 18.7 and SeaweedFS 4.59 over loopback. The published checkpoint `8938ae5` passed both database suites in [GitHub Actions](https://github.com/jerryboganda/crm/actions/runs/50895003183). The pinned Chatwoot build was also exercised in a private disposable sandbox on the approved server.

| Command | Result |
| --- | --- |
| `npm.cmd ci` | Clean install from the lockfile. npm reported zero known vulnerabilities across 99 packages at execution time |
| `npm.cmd run types` | Passed |
| `npm.cmd run format` | Passed |
| `npm.cmd run build` | Next.js 16.5.3 compiled the app. Fixture database access remains disabled in production mode |
| `npm.cmd test` | 16 tests passed in 36.9 seconds against PGlite and private local filesystem storage. The case and execution registers validated 80 acceptance IDs |
| `npm.cmd run test:postgres` | 18 tests passed in 30.8 seconds against native PostgreSQL and authenticated SeaweedFS. Migrations ran twice on the fresh disposable database. Anonymous bucket request returned 403 |
| `npm.cmd run test:verified-auth` | Passed separately on PGlite and native PostgreSQL with a private disposable mailbox for synthetic test addresses |
| axe-core 4.14.1 exploratory pass | No automated A/AA violations reported on sign-in, Today, Inbox and the 390-pixel Arabic Inbox using WCAG 2, 2.1 and 2.2 tags |
| `npm.cmd run release:check` | Exit 1 as expected. All final acceptance IDs are open |
| `npm.cmd run test:chatwoot` | Passed on a disposable Chatwoot CE v4.21.0 instance accessed through SSH. The API inbox round trip and cross-account denial passed |

## Automated results

- `browser.spec.ts` rehearsed signup, a retail workspace, private upload/download, exact Today drill-down with two tasks on the same thread, an edited catalogue-backed reply, draft retention, scheduling, rescheduling, completion, sandbox payment and cancellation. It rejected a skipped local date and checked horizontal overflow in English and Arabic at 360, 390, 768, 1280 and 1440 pixels. [Desktop inbox](demo-desktop.png) · [Arabic mobile inbox](demo-mobile-ar.png)
- `calendar.spec.ts` exercised tomorrow across a daylight-saving transition, late-evening scheduling in a half-hour time zone, explicit UTC compatibility and rejection of skipped and ambiguous local times. Escalation deadlines carry remaining minutes past a weekend and holiday and count actual elapsed open time when the clock advances.
- `sale.spec.ts` exercised real HTTP routes and authenticated sessions. It checked synthetic education, retail and blank workspaces, mismatched tenant and price, one-use invitations, staff task assignment, immediate access revocation, frozen sales credit, signature enforcement, delivery replay, partial-refund deduplication, settlement after a refund arrives, concurrent settlement using one merchant order ID, delayed fulfilment, stale checkout, one opportunity-specific reminder cancellation and owner-only masked CSV. The shared synthetic phone, catalogue code and merchant order reference stayed separate between workspaces.
- `storage.spec.ts` closed and reopened a disk-backed baseline database, applied later migrations twice and restored its archive into a fresh PGlite process. Both tenants kept separate amounts under the same catalogue code. A missing tenant context returned no tenant rows.
- `postgres.spec.ts` verified separate logins, denial of the other login’s tables and role, same-connection rollback cleanup, row-level denial of an incorrectly scoped write, and both workspaces remaining isolated. Concurrent workers delivered scheduled staff reminders once and requeued a reschedule. The escalation test saved policy through the owner UI, denied a manager's policy change, warned the assigned agent at five working minutes, escalated at ten, opened the conversation, and let the manager reassign it. A staff reply prevented a pending escalation. A private note kept the clock running.
- `auth-verified.spec.ts` blocked unverified sign-in and accepted verified signup through the local mailbox. It checked owner enrollment, denied manager invitation redemption before enrollment, and rejected access from a password-only session after the account became privileged. It also checked recovery-code challenges, revocation of other sessions, a single-use password reset, and MFA after signing in with the replacement password.
- `reply-collision.spec.ts` used two authenticated staff accounts. A new reply blocked the second send both after refresh and after a reload, and preserved the unsent text. After review, another intervening reply still caused the send to fail and kept the draft. Sending succeeded after the second review.
- `attachments.spec.ts` denied invalid and oversized files, verified storage bytes, private response headers, another workspace, the wrong actor and access revoked after grant issuance. A targeted run exposed a reused connection after 413 rejection. Returning 413 with connection close fixed the subsequent upload, and both full suites passed that path.
- `chatwoot.spec.ts` checked documented Platform and Application API paths and webhook registration. Signed multilingual receipt tests verified timestamp, raw-body HMAC, workspace/account/inbox isolation, stable replay, status and size, with no message text retained in the receipt ledger. The first sandbox run exposed that hex-only test passwords fail Chatwoot’s validation. After the harness generated passwords that satisfy the policy, it created two synthetic accounts and inboxes, read the customer message, confirmed the staff reply and private note, and denied the other account's read. The stack was stopped and its containers and network removed. The server blocked volume deletion, so the synthetic test volumes remain inactive.
- `billing.spec.ts` checked trial creation, owner access, retry after a seat is freed, seat limits and isolation from signed merchant settlement. The demo trial performs no charges.
- `catalogue-import.spec.ts` checked read-only preview, explicit mapping, atomic invalid-batch rejection, stale previews, ID preservation, scoped commit, replay and audit on native PostgreSQL.
- `reporting.spec.ts` exercised authorized daily/weekly overview and first manual replies, known time buckets, 30-day distinct opportunity conversion, frozen staff credit and net settled receipts after confirmed refunds. Attribution, satisfaction, review quality and ROAS remain uncollected.
- `losses.spec.ts` kept the lost-sales reason through reopen and linked a verified later purchase to its prior opportunity. Course and acquisition-source comparisons remain open.
- `saved-replies.spec.ts` checked owner approval/archive, finance and cross-workspace denial, and Arabic snippet insertion into an editable draft without sending. Changing the authenticated staff member on the same browser and conversation showed an empty draft for the new viewer.
- `consent.spec.ts` checked assigned access, separate marketing and sales-follow-up purposes, verified source and time, append-only history, opt-out precedence and independent manual support replies. The fixture does not exercise real provider STOP commands or scheduling policy enforcement.

## What was open at that earlier build

The embedded backup test runs only in the fixture suite. Native login, connection reuse, competing workers and some audit checks run only in the PostgreSQL suite. The targeted axe-core check is separate from the Playwright counts. Manual keyboard, screen-reader, zoom and slow-connection checks were pending. Later milestones above closed several of these. Chatwoot callback reachability, branded timeline reconciliation, real connector and merchant verification, production PostgreSQL and worker deployment, single-workspace restore, bilingual AI calibration and real-user acceptance remain open. See [status](../STATUS.md) and [provider gates](../PROVIDERS.md).

The supplemental accessibility scan loaded the npm `axe-core@4.14.1` bundle into a disposable Chromium session and selected `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` rules. The four scanned states reported no violations. File picker dialogs, downloaded files, manual assistive technology and human usability were outside that scan.
