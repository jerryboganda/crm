# Project status

**Build** `0.1.0-workspaces` on branch `completion`. The approved completion plan runs in twelve milestones, M0 to M11. M0 to M3 are done on synthetic data. M4, messaging, is next.

**Release** Blocked. The [manifest](requirements.json) records all 80 acceptance IDs, 65 cross-cutting entries and 551 linked subcases. Sixteen cases have implementations and none has final acceptance. The generated [checklist](ACCEPTANCE.md) holds the state of each case. The [master execution register](EXECUTION_REGISTER.md) records priority, responsibility, evidence and next work across those IDs. Every case still needs final acceptance.

## Working locally

- Milestone 3 adds a setup guide that can stop and resume, invitations by email, a message account for each business created by the worker, a logo, colour, locale and web address for each client, authenticator replacement and recovery, read-only support access that the owner approves, and a service console with totals only. See the [Delivery Gate](../anti-slop/gate-m3-2026-12-23.md).
- Milestone 2 replaces the single-page demo with real addresses for Today, Inbox, each conversation, Customers, each customer, Overview and settings. It adds customer records with profession, country, language, interests, labels, phone and email, light and dark themes, a phone sheet for customer details, saved drafts and positions, and motion that answers each action. See the [Delivery Gate](../anti-slop/gate-m2-2026-12-23.md).
- Milestone 1 adds contacts with several identities, teams and team-limited managers, a paged inbox with server-side search, saved views and counts, totals per currency, encrypted client connections with key rotation, a validated production mode, request limits, security headers and a log of refused access.
- Persistent loopback dev mode with passwords handled by Better Auth, education and retail samples, and a third blank workspace.
- The optional local identity mailbox exercises verified signup and password recovery with synthetic addresses. Reset revokes active sessions, and staff can sign out other sessions from the current browser.
- The verified identity profile requires an authenticator or a recovery code for owner and manager sessions. Workspace creation and manager invitation redemption require a session that completed MFA. A password-only session cannot inherit privileged access.
- English and Arabic Today, Inbox and Customers screens. An editable reply, private note, catalogue-backed quote, opaque checkout and internal task can be used from a single conversation. Staff can assign, schedule, reschedule and complete a follow-up from the thread, and Today opens the exact list even when there are multiple tasks on one conversation.
- The native PostgreSQL path uses separate non-owner identity and business pools, schema migration tooling, forced row-level security and transaction-local tenant context. The tests run the same sales rehearsal on PostgreSQL 18.7 and verify denials and context reset on a reused connection.
- The local PostgreSQL worker uses durable jobs to raise due staff alerts. It rechecks scope and task state, skips cancelled reminders and processes a reschedule once. The business time zone controls later-today, tomorrow and specific times. Existing workspaces default to UTC until the owner selects their zone.
- The same worker warns the conversation assignee and then escalates to managers while an enquiry waits for a reply. Owners set a weekly schedule, holiday closures and the two deadlines. Today polls for the role-scoped alerts, which open the conversation for reply or reassignment.
- A signed settlement confirms one sale and cancels only the paid opportunity’s reminders. A late checkout leaves the paid state intact. A duplicated partial refund is ignored. Separate fulfilment can arrive later, and the staff credit stays with the first sent offer after an assignment changes.
- Local one-use invitations, assignment and revocation. Owner-only settled sales CSV, isolated per workspace, excludes buyer details, protects catalogue cells from formula interpretation and records an audit event.
- Private conversation file upload and authorized download. The test suite uses an authenticated loopback S3-compatible store and also exercises the local object fixture. Cross-workspace requests and previously issued grants after revocation are denied.
- Owner-approved bilingual saved replies, manually inserted into editable message drafts, and separate conversation consent histories for marketing and sales follow-up. Recording consent or inserting text does not send a message. Drafts are bound to the authenticated viewer. Legacy drafts with no author remain outside the new lookup.
- An unsent reply retains the conversation version it was written against, including after reload. If the thread changes, staff must review the newer messages before sending the saved draft. The send request also checks the conversation version in its transaction.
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

The [provider smoke test](PROVIDERS.md) has verified the isolated Chatwoot API round trip. Connect the verified provider path to the branded UI with signed ingress, a transactional send outbox and safe reconciliation. Verify callback reachability and exercise actual messaging channels only on confirmed dedicated assets.

Prepare the protected staging runtime and approved staff mail delivery. Rehearse privileged sign-in, recovery and authenticator replacement on it before admitting pilot staff. Evaluate business-hours escalation in the private pilot.

## Open work and evidence

Production identity and email delivery, channel eligibility, coexistence and import, live ingress and timeline reconciliation, voice and provider media, delivery tracking, safe retries, real merchant catalogue/checkout, stock, manual order review and renewals remain open. Other work includes hosted billing, complete metering, consent enforcement for eventual provider sends, AI and transcription, marketing attribution, comprehensive accessibility and recovery exercises, and first-time staff and pilot sign-offs. Provider owners, scope and test requirements are in [PROVIDERS.md](PROVIDERS.md). The IDs and original requirement text live in the [checklist](ACCEPTANCE.md).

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
