# Project status

**Build** `0.1.0-links` on branch `completion`. The approved completion plan runs in twelve milestones, M0 to M11. M0 to M5 and M7 to M9 are built and tested on synthetic data. M6, the first client website's side of the connector, is released there but switched off. M10 went public on 2026-12-24, by invitation link only. No client uses it yet. For M11 the guides and documents are written. The parts that need people are open.

**Release** Blocked. The [manifest](requirements.json) records what is built and what is proven:

| | Built | Partly built | Not started | Accepted by a reviewer |
| --- | --- | --- | --- | --- |
| 80 acceptance checks | 67 | 12 | 1 | 0 |
| 65 entries from the rest of the brief | 48 | 10 | 7 | 0 |

"Built" means it works with made-up data in the automated tests. The [checklist](ACCEPTANCE.md) holds the state of each case, the [execution register](EXECUTION_REGISTER.md) its tests and what is missing, and [RELEASE.md](RELEASE.md) who has to act.

## Working locally

- The platform management addendum is built on branch `platform-api` and tested on synthetic data, and is not deployed. A drafting, a reviewing and an executing program read company summaries, draft changes and carry out the ones a person approved, with a record of every request, a stop for one and for all, orders and checked payments kept apart from approval, a six-step delivery list and a handover receipt. The [platform pages](platform/README.md) hold the guides, the contract and what it does not do. No real assistant app, mail server or card account has been used against it.
- **Learn** teaches the product inside the app: 153 short lessons with a drawn scene, a practice on made-up customers and a light on the real page. Each role has a path of its own, from a two-minute welcome to every feature, and the service console has one too. Leads see finished lessons only and can suggest one. Tests fail when a page, a feature or an action of the server has no lesson. A native Arabic reader and five new users have not tried it yet. See the [Delivery Gate](../anti-slop/gate-learn-2026-12-30.md).
- Work on the supplement scope has started. Owners change a person's role and teams in place, name a second admin, hand the business over and archive teams. Verifying payments and downloading files are given to each person. A manager limited to teams sees and changes only what those teams have. See the [Delivery Gate](../anti-slop/gate-roles-2026-12-25.md).
- Milestone 11 adds guides for staff and owners in both languages, a demo with ready accounts, a table reference and an API description that are generated and tested, broadcasts to customers who agreed, connecting WhatsApp by signing in with Facebook, and a sign that a page is on its way on slow lines. See the [Delivery Gate](../anti-slop/gate-m11-2026-12-24.md) and [the demo](DEMO.md).
- Milestone 10 adds a public front page with a sale the visitor can play, an activity log for owners, a recipe for one server with fixed limits, encrypted nightly backups with a weekly test restore, email to the operator when something stops, the return of one business from a backup without touching the others, and safe recovery of a whole server. See the [Delivery Gate](../anti-slop/gate-m10-2026-12-23.md) and [the handbook](OPERATIONS.md).
- Milestone 9 adds reports that open the records behind each figure, advertising spend with dated exchange rates, lost-sale comparisons, and files that expire after a day. The product can charge clients through its own Stripe account, with trials, seats, limits, optional paid excess, grace and cancellation, and never mixes that money with client sales. Owners give their own programs limited keys and signed updates, take a copy of the whole business, set how long things are kept, remove one customer, and close the business. A busy client cannot hold up the others, and the service console shows trouble, income and closures. No real Stripe account has been used. See the [Delivery Gate](../anti-slop/gate-m9-2026-12-23.md) and the [client API](API.md).
- Milestone 8 lets each client connect its own AI provider with a monthly limit. Staff can ask for a suggested reply that names its sources and carries only prices the app inserted. Voice notes get editable words. Sent replies are compared with what was true when they left, and a supervisor settles each finding with a reason. Likely buyers are ordered with reasons. The owner writes the agent's profile, tries it, publishes it and can bring an earlier version back. The agent answers by itself only about topics that passed a test of 50 conversations, and only when the owner has switched that on. A person sends every other reply. Checks stay in trial until the model passes a test on examples that a bilingual person confirmed. It has run only against a stand-in service. See the [Delivery Gate](../anti-slop/gate-m8-2026-12-23.md).
- Milestone 7 adds six automatic follow-ups that start switched off, messages planned from a conversation, closing a conversation with a rating request, approved WhatsApp templates, one policy check before anything automatic is sent, a check against real conversations before a workflow is turned on, pauses by workflow, channel or everything, and a history with reasons. See the [Delivery Gate](../anti-slop/gate-m7-2026-12-23.md).
- Milestone 6 lives in the first client's own repository. It answers the same [contract](CONNECTOR.md) as any other website, so this product holds no code for that client. It is switched off and has not been tried with a real payment.
- Milestone 5 adds one connector contract for any client website, live prices and eligibility, account linking with consent, checkout links with an opaque reference, paid and active as separate states with a late alert, renewals and top-ups, offline payments confirmed by a second person, a daily comparison with a review queue, stock, dispatch and delivery for shops, a sales overview with a board, and a payment page for the customer. It has run only against a stand-in website. See the [Delivery Gate](../anti-slop/gate-m5-2026-12-23.md) and the [contract](CONNECTOR.md).
- Milestone 4 connects conversations to the message server: signed intake, replies that are never sent twice by the system, sent, delivered, read and failed states, files and voice notes in both directions, live screens, who is replying, hand-over with a private note and mention, sharing by presence, team, language and load, an out-of-hours answer, a channel list with owners and approvals, and a one-time import of past WhatsApp chats. It has run only against a stand-in message server. See the [Delivery Gate](../anti-slop/gate-m4-2026-12-23.md).
- Milestone 3 adds a setup guide that can stop and resume, invitations by email, a message account for each business created by the worker, a logo, colour, locale and web address for each client, authenticator replacement and recovery, read-only support access that the owner approves, and a service console with totals only. See the [Delivery Gate](../anti-slop/gate-m3-2026-12-23.md).
- Milestone 2 replaces the single-page demo with real addresses for Today, Inbox, each conversation, Customers, each customer, Overview and settings. It adds customer records with country, language, interests, labels, phone and email, light and dark themes, a phone sheet for customer details, saved drafts and positions, and motion that answers each action. See the [Delivery Gate](../anti-slop/gate-m2-2026-12-23.md).
- Milestone 1 adds contacts with several identities, teams and team-limited managers, a paged inbox with server-side search, saved views and counts, totals per currency, encrypted client connections with key rotation, a validated production mode, request limits, security headers and a log of refused access.
- Persistent loopback dev mode with passwords handled by Better Auth, education and retail samples, and a third blank workspace.
- The optional local identity mailbox exercises verified signup and password recovery with synthetic addresses. Reset revokes active sessions, and staff can sign out other sessions from the current browser.
- The authenticator is each person's choice, the service console included (DEC-018). Whoever has none is asked at every sign-in by a pop-up that closes. Once it is on, a session without a code opens nothing.
- English and Arabic Today, Inbox and Customers screens. An editable reply, private note, catalogue-backed quote, opaque checkout and internal task can be used from a single conversation. Staff can assign, schedule, reschedule and complete a follow-up from the thread, and Today opens the exact list even when there are multiple tasks on one conversation.
- The native PostgreSQL path uses separate non-owner identity and business pools, schema migration tooling, forced row-level security and transaction-local tenant context. The tests run the same sales rehearsal on PostgreSQL 18.7 and verify denials and context reset on a reused connection.
- The local PostgreSQL worker uses durable jobs to raise due staff alerts. It rechecks scope and task state, skips cancelled reminders and processes a reschedule once. The business time zone controls later-today, tomorrow and specific times. Existing workspaces default to UTC until the owner selects their zone.
- The same worker warns the conversation assignee and then escalates to managers while an enquiry waits for a reply. Owners set a weekly schedule, holiday closures and the two deadlines, and may let a late chat move to the next free person. Each reply in a conversation says how long the customer had waited for it, in all and in opening hours. Today polls for the role-scoped alerts, which open the conversation for reply or reassignment.
- A signed settlement confirms one sale and cancels only the paid opportunity’s reminders. A late checkout leaves the paid state intact. A duplicated partial refund is ignored. Separate fulfilment can arrive later, and the staff credit stays with the first sent offer after an assignment changes.
- Local one-use invitations, assignment and revocation. Owner-only settled sales CSV, isolated per workspace, excludes buyer details, protects catalogue cells from formula interpretation and records an audit event.
- Private conversation file upload and authorized download. The test suite uses an authenticated loopback S3-compatible store and also exercises the local object fixture. Cross-workspace requests and previously issued grants after revocation are denied.
- Owner-approved bilingual saved replies, manually inserted into editable message drafts, and separate conversation consent histories for marketing and sales follow-up. Recording consent or inserting text does not send a message. Drafts are bound to the authenticated viewer. Legacy drafts with no author remain outside the new lookup.
- An unsent reply retains the conversation version it was written against, including after reload. If the thread changes, staff must review the newer messages before sending the saved draft. The send request also checks the conversation version in its transaction.
- A private note has its own draft on the device, apart from the reply. Switching, pasting, dropping, stored files, suggestions and recordings never move words or files between the two. A conversation reopens at the message being read, and the list returns to its place on a phone and a computer, until the tab closes or the person signs out.
- The app installs on a phone or a computer in English or Arabic. A person can turn notifications on for each device, choose the kinds and set quiet hours. A tap opens the right business and chat, also after a sign-in. A signed-out, removed or silent device gets nothing. Without the server's key pair the screen says so, and the number waiting stands in the title of the page.
- A business defines its own labels, each with a name and a colour. Staff put one on a customer with one tap, beside the conversation or on the customer's page. Lists, saved views, broadcasts, files and the client API use them. The labels typed before are carried over. A label never changes an offer, a payment or a report.
- Manager reports track period and channel, first manual replies, current pending work, opportunity conversion and confirmed receipts by currency and credited staff. Local loss reasons stay linked to their opportunity after reopening and recovery.
- Owner catalogue CSV import includes column matching, scoped preview, atomic commit, stale-preview detection and replay protection. The separate demo trial tracks active seats and rejects a new invitation redemption when capacity is full. It has no charge or auto-renewal.
- Pinned Community Chatwoot API adapter and separate harness. A disposable CE instance on the approved server passed the synthetic inquiry, reply, private note and cross-account denial checks through SSH. An inbound receiver checks the signed message-event envelope and stores scoped, deduplicated receipt metadata in the fixture.

## Resume

```powershell
Set-Location -LiteralPath 'D:\All Projects\CRM\conversation-sales'
git status --short --branch
git remote -v
git log -1 --oneline
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd test
npm.cmd run format
npm.cmd run types
npm.cmd run build
npm.cmd run release:check
```

The release command intentionally exits 1 while any mandatory row is unresolved. See [verification](evidence/VERIFICATION.md) for the current builds and skipped checks. To use the build, run `npm.cmd run bootstrap` and open [the loopback app](http://127.0.0.1:3100). For the native suite, use the [PostgreSQL guide](POSTGRES.md) and [private S3 integration](ATTACHMENTS.md), then run `npm.cmd run test:postgres`.

## Next executable work

1. Launch. It waits for room on the server, a certificate for the public address, a mail account and a place for backups outside the server. [RELEASE.md](RELEASE.md#launch-day) has the steps.
2. One run of the first client's website against its payment provider's test host, before its switch goes on.
3. One real channel of each kind. [PROVIDERS.md](PROVIDERS.md) lists the accounts and approvals.
4. One real AI provider, with the 77 examples checked by a bilingual person.

## Open work and evidence

Not proven: real channels and numbers shared with a phone, a real mail provider, a real client website and payment provider, a real Stripe account and prices, a real AI provider and its Arabic, a real advert that opens a chat, the installed app and its notifications on a real iPhone and Android phone, the public address, a backup outside the server, a screen-reader user, five first-time staff, and both pilots.

## Owner decisions

The owner answered the 22 questions from the [checkpoint report](../output/pdf/PROJECT_COMPLETION_AND_PENDING_DECISIONS_REPORT.pdf) in the project popups. The identifiers below match [the report data](project-report-data.json).

| Decisions and access | Approved scope and next verification |
| --- | --- |
| DEC-001, APR-001, ACC-001 | Private staging with synthetic data on the designated existing host. SSH access was verified using the saved key. Use existing capacity for a loopback rehearsal. A public release and spending require separate approval. |
| DEC-002, APR-002, ACC-002 | Verify education and payment behaviour in this project using repository fixtures. OET and Fawaterak provider-side acceptance still needs authorised test contracts or evidence. |
| DEC-003, APR-002, ACC-003–004 | Use only dedicated test messaging assets from the OET project when they can be verified. Keep history import off and use local fixtures where dedicated assets are unavailable. |
| DEC-004, APR-002, ACC-005 | Use the repository's sanitized retail fixtures for engineering verification. Retail pilot sign-off still needs a business lead. |
| DEC-005, APR-003, ACC-006 | Verify local billing and a dedicated Stripe test sandbox. Use local tests until an eligible sandbox is available. |
| DEC-006, APR-004, ACC-007 | Generate synthetic English, Arabic and mixed speech examples and process them locally. Human-labelled accuracy evidence remains part of acceptance. |
| DEC-007, ACC-008 | Assign the two pilot leads by domain and prepare the tests for five first-time staff and an independent reviewer. Human participation and sign-off require actual participants. |
| DEC-008, ACC-008 | Prepare the full enterprise launch scope. Commercial sign-off needs the accountable product, privacy, pricing and support owners. Production release is a separate gate. |
| DEC-009, ACC-009 | Start with synthetic spend and referral fixtures. Use a sanitized, dated export with currency and time zone for the final pilot reconciliation when one is available. |
| DEC-010, 2026-12-24 | Launch on the existing server, in place of the rehearsal and within fixed limits. |
| DEC-011, 2026-12-24 | No mail account. Everyone joins by a link that someone hands over. |
| DEC-012, 2026-12-24 | Backups outside the server come later. Until then they share the server's fate. |
| DEC-013, 2026-12-24 | The authenticator is optional for everyone, the service console included. The owner accepted that a stolen password is then enough to get in. This departs from S1.04, which asks for it on privileged roles. |
| DEC-014, 2026-12-25 | The supplement scope asks for multi-factor authentication for administrators. The owner keeps DEC-013: it stays optional. The scope says a departure needs both parties to agree, so the client's written agreement is still needed. |
| DEC-015, 2026-12-30 | A decision in the service console that lets a program act, such as approving a change, asks for the password again, and for an authenticator code wherever accounts are verified. Without an authenticator it is refused there. Signing in stays as DEC-013 says. |
| DEC-016, 2026-12-30 | The platform management addendum asks to resolve DEC-013 and require multi-factor authentication for privileged roles. Wherever accounts are verified, the service console now opens only to an operator with an authenticator, which replaces DEC-013 and DEC-014 for operators. For business owners and managers it stays optional, and whether to require it of them is still the owner's to decide. |
| DEC-017, 2026-12-30 | No nightly backups and no copy outside the server. The owner chose this after being told that lost data cannot be restored, had the copies already made erased and withdrew the requirement for a copy outside the server. On 31 December 2026 the owner kept point-in-time recovery, which holds three days on the same server. `CRM_BACKUPS=on` brings backups back. |
| DEC-018, 2026-12-31 | The authenticator is compulsory for nobody, the service console included. Every sign-in without one shows a pop-up that advises it and can be closed. A decision in the service console asks for the password, and for a code from whoever has an authenticator. The owner chose this, which replaces DEC-014 and DEC-016 and changes DEC-015. It departs from S1.04, and the scope says a departure needs both parties to agree, so the client's written agreement is still needed. |
