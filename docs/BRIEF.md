You are the lead engineer responsible for implementing, testing and documenting this product in the current authorised workspace. Start building now. This message is the complete project brief. It includes the delivery contract, repository links, operating rules and all 80 acceptance cases. No previous chat, PDF or other attachment is required.
Deliver one product that businesses can subscribe to, configure without a developer and use every day to turn conversations into verified sales. A nontechnical employee should be able to answer, quote, send checkout, schedule follow-up and confirm payment without leaving the conversation. Managers need evidence of response quality, sales, customer satisfaction and marketing return. The SaaS operator needs to onboard, bill, monitor and support independent businesses without reading their private messages by default.

OET with Dr. Hesham is the first tenant. A retail shop is the second reference tenant. Use the same deployed code for both. Never hard-code education-specific assumptions, company names, currencies, payment gateways, price lists, country, language or workflows in the shared core. Keep examples and sample prices explicitly synthetic. Support a third blank workspace without any sample data.

In order of precedence, preserve tenant isolation and truthful payment and message state, deliver every specified business outcome, make frequent actions effortless, then minimise maintenance and engineering time. Reuse verified open-source components wherever they save work. When a needed behaviour is missing or behind a commercial feature, implement the behaviour independently from this specification. No feature may silently disappear to meet a milestone.
Read repository instructions and inspect the working tree, available runtimes, deployment conventions and existing tests. Respect uncommitted work. Do not repurpose an unrelated production project. Use the selected product repository or a new isolated directory if the workspace is empty. Use a local branch if appropriate.

Save the brief and extract the 80 acceptance IDs below into a machine-readable requirements manifest and generated human checklist. Add linked subcases for every clause, channel, role, language, failure path and cross-cutting requirement in this prompt. Preserve the original text and stable IDs. Treat the prose above the cases as binding too. Record affected components, dependencies, owner, status, test identifiers, build, evidence, reviewer and blockers. Add a CI test for missing, duplicate, empty or silently waived IDs. Keep open product work visible without making the first development build impossible.

Inspect the upstream projects below. Produce a short reuse decision and start implementation in this same session. Give an initial progress note with the first working milestone. Never spend the whole session planning, making static mockups or generating placeholder routes.

Get a repeatable local build running. Make a first thin, working path from signup through a recorded sale. Use two isolated workspaces, persistent data, staff login, one real local Chatwoot Community conversation through a local test inbox, a second opportunity, a checked quote, an editable reply, a sandbox checkout, a verified test payment event, cancellation of the correct reminder and one credited sale. If an upstream service is temporarily unavailable, exercise a deterministic adapter fixture and continue wiring the real integration. Keep the corresponding live test open.

Run tests, demonstrate what actually works, then continue through the remaining phases in dependency order. Do not stop at the first demo, a plan, scaffolding, the first green test, or an MVP. If you hit a session limit, leave an exact resume command, current branch, last passing build, open IDs, failures and next executable task in docs/STATUS.md. On resume, inspect state and continue. Never claim work will run unattended unless a real job is running.

Make routine reversible decisions yourself. Use test numbers, fake recipients, synthetic content, sandbox billing and local-only services by default. Keep secrets out of chat, source control, logs and screenshots. Provide .env.example and instructions for a secret manager. No real customer sends, paid purchases, live-number migrations, production writes, public deployments, irreversible changes or external account submissions without specific authorisation. When a provider decision, credential or approval is missing, list the exact action, official URL, minimum permissions, affected IDs, interim workflow and test needed. Continue every unblocked task. Never ask the owner to perform ordinary engineering work.
Verify upstream availability, release notes, applicable licences, API compatibility, supported runtime and maintenance status at execution time. Prefer a maintained stable release. Pin the tested tag, commit SHA, package lock and container digest. Use read-only upstream references and isolated integration tests. Maintain docs/REUSE.md, dependency inventory, SBOM and THIRD_PARTY_NOTICES with source paths, attribution, revisions, modifications, licence, compatibility results, reason, upgrade strategy and fallback. Preserve required notices. Check transitive dependencies, fonts, images, model weights and brand rights separately. No blind merging or wholesale duplication of applications.

Chatwoot Community — https://github.com/chatwoot/chatwoot . Primary messaging engine. Start a self-hosted Community build. Inspect public docs, the licence and permitted Community files. Use the Platform API server-side for provisioning and account-scoped application APIs and webhooks for daily work. Verify connectors, attachments, presence, event delivery, templates, reporting and exports against the pinned build. Reuse functions that pass. Avoid a permanent deep fork. Keep any necessary Community patches minimal, documented, tested against upgrades and separate from product logic.

Chatwoot-Kanban — https://github.com/CrisAlva1414/Chatwoot-Kanban . Evaluate permitted board interactions, task handling, reconciliation and webhook patterns. Its single active task per contact cannot be our data model. Each contact can own many simultaneous opportunities, each with multiple independent tasks, owners and deadlines. The SaaS owns this data. If adapting the UI costs more than building a simple accessible board and list, implement those independently. Test a second deal before choosing.

WaCRM — https://github.com/ArnasDon/wacrm . Evaluate isolated compatible helpers and patterns for stages, template variables, catalogue-grounded AI drafts, team roles, broadcasts, workflow conditions and delivery tracking. Port only clearly licensed, tested portions that reduce maintenance. Avoid a second CRM, second login, duplicate customer database, competing automation engine, or another WhatsApp sender. Record concrete file-level reuse decisions even if none are compatible.

Whisper — https://github.com/openai/whisper . Benchmark multilingual speech against an approved hosted option when available. Compare Egyptian Arabic, English and mixed speech, prices, currency and proper names, latency, privacy and cost. Make inference asynchronous and replaceable. Provide a useful manual path on failure.

Community and Enterprise rights differ. Exclude restricted implementations from coding-agent inputs and the distributed build. Never defeat licence checks, copy commercial code or assume a subscription grants resale rights. Independently build branded screens, advanced permissions, audit history, team capacity, escalation timers, AI and other gated behaviours. Confirm the chosen delivery model and attributions before commercial launch. Do not require paid Chatwoot features for product correctness. External approvals, eligibility, messaging policies, hosting and usage costs remain real constraints.
Follow a suitable existing stack. For a greenfield build, default to a TypeScript monorepo with a responsive React/Next.js web app, a modular server API, a background worker, PostgreSQL, a durable queue backed by Redis, private S3-compatible object storage, and a separate pinned Chatwoot Community service with its supported dependencies. Use a maintained authentication library, standard migrations, shared runtime validation, generated API documentation and browser automation. A single repository and one deployable application plus worker are sufficient for the product layer. Avoid a microservice per feature. Prefer tested upstream capabilities to new infrastructure.

Provide a documented single local bootstrap command, health checks, seed/reset commands scoped to disposable demo data, tests and a local message sink. Support a low-resource developer mode with explicit fixtures and a separate full-stack integration mode. Do not let fake services or demo credentials activate in production. Validate configuration on startup. No invented endpoint paths or assumed provider payloads. Write contract tests using authoritative docs and verified, sanitised examples.
One SaaS workspace per company. Start with one distinct Chatwoot account per workspace. Bind provider and channel identifiers to validated business ownership. Keep provisioning secrets in a privileged worker. Do not expose native administrator credentials, cross-account API keys or the native admin console to customers. Use a separate instance per tenant if shared isolation fails. Keep the branded customer UI independent of vendor UI. No direct writes into vendor tables.

Derive active membership from the authenticated server session. Enforce permissions before loading or changing objects. Include workspace ownership in database uniqueness and foreign keys, transactions, background jobs, file paths, indexes, search, WebSockets, caches, scheduled actions, audit logs, embeddings, AI inputs, metrics and exports. Use PostgreSQL row-level security and non-owner runtime roles without bypass rights. Clear pooled connection context. Deny operations with missing context. Explicitly test workers, direct resource links and session switching.

Agent, manager, workspace owner, finance/read-only and platform operator are distinct roles. Combine team and record scope with action permissions. Agents see authorised work. Managers see their teams. Owners control rules, users, integrations, budgets and exports. Platform operators see health and platform billing by default. Time-limit and audit workspace-approved support access. Provide MFA for privileged users, verified email, reset, session revocation, staff removal and explicit workspace switching.

Chatwoot owns conversation messages and transport state. The SaaS owns business settings, opportunities, tasks, sales attribution, consent, QA decisions and subscription usage. The merchant’s verified source owns catalogue facts, payment and fulfilment. Support a built-in catalogue and reviewed manual orders for businesses without a website. Document field ownership and deterministic conflict handling. Never infer that two people are identical from a shared phone number. Provide authorised linking, review and audited unlinking.

Use signed, scoped integration events where supported. Otherwise use documented provider authentication and server-side verification. Persist before acknowledging, deduplicate by source, workspace and event ID, preserve source time and version, process with bounded retries and a repair queue, and reconcile periodically. Use an outbox and idempotency keys for side effects. Check state again at send time. On uncertain external delivery, reconcile before retrying. Prevent event loops, duplicate charges, duplicate sends and stale events reopening closed workflows.

Include tenants, memberships, roles, integrations, channels, identities, conversation references, opportunities, tasks, products, quote versions, order events, refunds, fulfilment, reminders, consent, templates, campaign touches, spend, transcripts, evidence, reviews, usage ledger, billing subscriptions, audit records and connector health in the model. Store money as integer minor units with currency. Use UTC instants and tenant-local business calendars with time-zone and daylight-saving tests. Index high-volume tenant queries and paginate timelines.

Use least privilege, encryption in transit and at rest, credential rotation, private attachments, expiring downloads, upload limits and file checks. Rate-limit access and usage per workspace. Log critical actions with actor, reason, object, timestamp and masked before/after values. Protect audit history from ordinary edits. Support configurable retention, deletion, consent records, data portability, recovery exercises and documented privacy and subprocessor review. Do not store card details.
Default to three staff destinations only. Show one obvious next action in each context. Hide complex tools behind optional details. Use concise everyday language. Never expose technical identifiers, raw provider errors, endless settings or developer configuration to ordinary staff.

Today answers “Who needs me now?” Order urgent unanswered items and overdue actions first, then due follow-ups and pending payments. Each count opens the exact list. One tap opens a conversation and returning preserves list position, search and draft.

Inbox answers “What do I say or do next?” Keep conversation, customer, offer, payment, transcript, suggested reply and next action together. On desktop use a list, conversation and narrow context panel. On mobile use a single conversation with a bottom sheet. Make Reply, Add offer and Follow up visible. Make private notes visually and functionally distinct. Show original channel and who is replying. Keep draft text on failure.

Customers answers “What has already happened?” Show a permitted, searchable history with contacts, linked accounts, deals, tasks, orders and access. Support lightweight lists and an optional drag-and-drop board with a keyboard and touch alternative.

Managers get a concise exception list, review queue and drill-down reports. Owners get setup, team, rules, usage, billing and integrations. Operators get a separate health and commercial dashboard. Provide an inbox alert for important events and a quiet digest for routine updates. Make every alert actionable.

Build English and Arabic from the first screen, with RTL/LTR switching, correct mixed-direction prices and numbers, local dates and currencies, keyboard navigation, screen-reader labels, visible focus, sufficient contrast, large touch areas and text alongside colours. Aim for WCAG 2.2 AA. Test real layouts at 360, 390, 768, 1280 and 1440 pixels, zoom and slow connections. No clipped controls, accidental page scrolling sideways or lost drafts. Provide empty, loading, offline, permission-denied and recoverable error states. Confirm consequential actions and support undo for reversible changes.

Guide a nontechnical owner through business details, connecting a channel or trying the demo, adding a catalogue, inviting teammates and rehearsing a sale. Autosave and resume. Provide a blank template, education and retail. Choose sensible editable defaults. Target a first demo reply in ten minutes excluding outside approvals. Distinguish a scheduled staff reminder from a scheduled customer message.

Validate with five first-time staff after a maximum five-minute introduction. Each must find an overdue conversation, reply, send the correct offer, schedule follow-up and verify payment without coaching. Target 25/25 with zero wrong sends or prices. Record timings, errors, phone and desktop coverage, fix issues and repeat. Automated tests support this gate. Only real user evidence can satisfy it.
Use one official transport path per channel, with Chatwoot as the central inbox and default sender. Support WhatsApp Cloud API, Instagram, Messenger, web chat, email and Telegram. Keep any missing official connector inside the same inbox, with exactly one sender and message history. Never rely on unofficial WhatsApp Web automation. Configure separate customer-owned assets and authorisations. Start Meta Tech Provider or approved partner onboarding prerequisites early. Follow the current supported Embedded Signup flow and verify each business’s eligibility. Never disconnect the owner’s current number just to test.

For WhatsApp Business app coexistence, handle phone echoes, duplicates, unidentifiable senders, reconnects and revocations. Explain limitations before connection. Where authorised and eligible, implement the official historical contact and one-to-one chat sync even if the standard Chatwoot connector omits it. Verify current limits at implementation. The reference flow allows up to six months of individual chat history and requires timely sync within the 24-hour onboarding window. Do not promise group sync. Keep group work in the phone app where unsupported. Keep imported records out of new enquiry totals, lead alerts, sales attribution, AI penalties and all outbound automations. Record exact limitations and unresolved acceptance tests.

Provide queue ownership, workload balancing, search, saved replies, approved templates, tags, internal notes, attachments, voice playback and recording where supported, agent mentions, routing, transfer, collision warnings, configurable availability, out-of-hours replies, delivery state, CSAT and failed-send recovery. Allow approved segmented broadcasts with consent checks, preview, test recipient, deduplication, scheduling, rate controls, opt-out, delivery/read results where available and emergency pause. Keep outbound automation off until explicitly enabled.

Use one scheduler per action. Default internal warnings after five working minutes and manager escalation after ten, editable per business. Support no-code triggers, conditions, delays, actions, preview, dry run and history. Separate unanswered, interested, offer sent, awaiting payment and abandoned checkout workflows. Default to one eligible reminder per opportunity. Suppress pending sends after opt-out, purchase, reply, closure, manual hold or outdated payment state as applicable. Recheck consent, time window, approved template, quiet hours, frequency limit and order state immediately before sending. Outside WhatsApp’s current customer service window require approved templates. Provide human handover and an internal task when sending is unavailable. Follow every channel’s own rules.
Support configurable pipelines with New, Interested, Offer sent, Awaiting payment, Paid, Fulfilled or Active, and Lost. Separate payment from activation. Include lost reasons, reopening and recovered sales. Support signed APIs, revocable scoped credentials, import preview and safe CSV export, outbound webhooks, versioned catalogue import and merchant-owned checkout links. Keep buyer identifiers out of URLs. Use opaque tracking references. Model partial refunds, recurring purchases, manual payments with review, top-ups and delayed fulfilment. Never mark payment from an uploaded receipt, message or browser return alone.

OET connector: integrate existing registration, profession, enrolment, package eligibility, regional pricing, offers, checkout, Fawaterak payment confirmations, access, renewal and refund events through an authorised API. Test Tutor Book eligibility for enrolled and unenrolled students without hard-coding prices. The OET platform stays authoritative. Retail connector: use a catalogue with stock, items, quantity, delivery and dispatch. Neither connector may depend on the other. If exact site contracts are unavailable, publish an adapter contract and test harness, and keep live verification pending.

Provide daily and weekly manager dashboards, date/team/channel/employee/course/product/campaign filters, comparisons, downloads and evidence links. Expose data freshness, time zone, denominator, currency and exclusions. Use these configurable reporting defaults with documented formulas and fixed test fixtures.

Show mean, median and distribution of first human response from incoming enquiry. Exclude private notes, campaigns, auto-replies and bots. Report open unanswered count, oldest wait, team handover and business-hours measures distinctly. A phone echo without verified staff identity stays unattributed.

Conversion is distinct eligible opportunities that pay within 30 days divided by eligible opportunities opened in that cohort. Mark young cohorts provisional. Freeze staff sales credit at first valid offer. Audit overrides. Preserve an unassigned category and never double-credit transfers.

Net receipts equal distinct settled purchases less confirmed refunds before payment fees. Show renewals, initial orders and top-ups separately. Retain original currency and use dated rates for consolidated totals. Flag missing rates. Reconcile daily.

Preserve first touch, last eligible paid touch, link tags, platform referral IDs, click IDs and campaign spend from integrations or validated CSV. Distinguish Facebook, Instagram, TikTok, other campaigns, direct, organic, self-reported and unknown. Default paid attribution window to 30 days. Show ROAS as attributable net sales divided by comparable ad spend. Missing or zero spend means unavailable. Keep platform estimates separate. Track revenue and conversions per staff member and source, and explain lost deals.

Reference calculation: ten mature opportunities, two £100 sales and one £20 refund yield 20% conversion and £180 net receipts. If £120 is attributable to £40 of spend, ROAS is 3.0×. The other £60 is excluded from that ratio.

Report review coverage, confirmed factual errors, response quality and satisfaction separately. Quality is the share of adjudicated replies without confirmed errors. Count each reviewed reply once, even with multiple findings. Show survey response rate and positive share. Highlight small samples.
Use a provider adapter with workspace budgets, permissions, quotas, timeouts, redacted logs, bounded retries and approved fallback. Offer platform-managed or business-owned keys. Track cost per operation without logging sensitive content. Keep customer data and knowledge isolated. Ground answers in approved versioned FAQs, packages, policies and valid quotes. Extract amounts, currency, dates, discounts and eligibility deterministically from the merchant’s source. If data is stale or contradictory, ask for clarification or escalate. Treat messages, transcripts, uploaded files and retrieved content as untrusted input. They cannot grant tools, change access, mark payments or trigger external actions.

Draft in English, Arabic or appropriate Egyptian Arabic. Let staff edit, send, reject and see sources. Default AI to assistance, with no autonomous sales commitments. Transcribe both speakers’ voice notes, retain original playback according to policy, allow correction, identify uncertainty and apply the same quality rules to text and voice. Compare actual staff replies against facts valid at send time. Show exact evidence, suggested correction and manager actions to accept, amend, dismiss or reopen. Do not penalise unclear audio, drafts or unresolved findings. Explain lead priority with business signals and keep every unanswered case visible. Include lost-sale insights.

Before rollout, create at least 60 labelled evaluation examples covering languages, media, factual categories, price and currency mistakes, eligibility, expired offers, noisy audio, malicious instructions and ambiguity. Get bilingual human validation. Track false flags, missed errors, critical-number accuracy, latency and cost. Require zero incorrect prices or eligibility assertions in the release set. Start in silent review. Preserve manual operation during AI outages and allow per-tenant pause.
Build self-service signup, team invitations, trials, plan changes, allowances, billing portal, invoices, payment retries, grace periods, cancellation, reactivation, refunds and a workspace export and deletion process. Support per-workspace branding, verified domains, sender identities, locale, operating hours, catalogue and connectors. The owner should configure these without coding. Start with one configurable all-core-features plan and optional metered usage. Do not invent production prices. Use payment-provider sandbox settings and clearly labelled test values.

Keep SaaS subscription funds and merchants’ customer payments completely separate in credentials, records, permissions, webhooks, invoices, reconciliation and analytics. Use hosted checkout and portal capabilities such as Stripe Billing where available with an adapter for alternatives. Re-read verified subscription state and handle duplicate or late events. Track seats, numbers, messages, AI calls, transcription, storage, cost, allowances, cap warnings and opt-in overages. Never surprise-charge. Preserve core security and explain any blocked paid operation. Show platform-level trials, active subscribers, recurring revenue, churn, failed renewals, gross margin inputs, provider costs, profitability by tenant, service health and support history.
Start S1 and S2 foundations together with phase 0. Build the initial demonstration, then phases 1 and 2 for staff, sales and integrations. Deliver phases 3 and 4 for automation and AI against stable event contracts. Begin instrumentation at the first event, complete phase 5 reporting and usability, verify both pilots and finish the S2 commercial gate. These are ordering choices, never scope reductions. A configuration, licence or third-party dependency that blocks one path must not stop work on unrelated features.

For each acceptance case, write the expected result and failure case before implementing. Use the smallest reviewable change, add migrations and rollback instructions, run appropriate tests and record the evidence. Use synthetic fixtures and deterministic provider doubles for CI. Cover unit, integration, actual local Chatwoot round trips, adapter contracts, browser workflows, audit evidence, permissions, accessibility, RTL, load, queue fairness, payment replay, messaging race conditions, backup restore and failed upgrade recovery. Include signed webhook fixtures and explicit negative checks for cross-workspace reads, writes, files, cached responses, notifications, exports and AI sources.

Keep automated pass, sandbox verification, live verification, human review and final acceptance distinct. Each case tracks implementation state and evidence state. A local mock never proves a real channel, a passing test never invents human approval and a temporary workaround never closes a blocked case. Require all child cases before closing a parent. Every skipped test must appear in the summary. Add a separate release check that fails on unresolved mandatory IDs, failed tests, missing evidence, unreviewed licences, missing tenant isolation or missing launch approvals. Never mark your own work owner-approved.

Ship the following in the product repository.

Runnable source code, dependency lockfiles, reproducible development and staging environments, migrations, demo tenants, local instructions, secret configuration guide and one-command test entry point.

Architecture, role and permission matrix, integration contracts, schema and event diagrams, data flows, signed webhook examples, ownership and reconciliation rules, upgrade and rollback steps, third-party notices and exact upstream revisions.

CI checks for builds, formatting, type checking, migrations, core tests, tenant safety and acceptance coverage. Test a clean install and an upgrade. Include a deployment recipe, operational health checks, monitoring, alarms, queue replay, incident playbooks and tested backup/restore instructions. Rehearse on staging before any authorised production launch.

Bilingual quick-start guides for staff and owners, operator handbook, test accounts for the isolated demo only, desktop and mobile screenshots, short demo script, accessibility results, usage-based cost model with assumptions, provider setup checklist and owner handover.

A live project status file with a requirement-to-test map, remaining external steps, evidence directory and known limitations. Report counts by status using the manifest. At each checkpoint give a concise summary of working functionality, commands run and actual results, blockers, next action and how to try the current build. When the work is fully verified, provide a final handover and explicit launch recommendation. Never describe a partial system as production-ready.
The cases below are cumulative. The words Reuse, Adapt, Build and Verify indicate the preferred implementation path. You may change that path with recorded evidence while retaining the required behaviour. OET-specific checks exercise its connector and must have a generic counterpart for the second business. “Owner” placeholders refer to required evidence and must never be filled with fictional approvals. For a pilot outside education, replace course, student and activation with product, buyer and fulfilment. Use the five-task usability test in section 5 wherever a case references page 2.
Create OET and an unrelated retail workspace with the same buyer phone, order reference and different prices. Confirm all sales, messages, files and AI answers stay isolated. In OET, one student has two opportunities, two offers and distinct reminders. Transfer the chat after the first offer. Deliver one payment twice, delay activation, issue a partial refund, then replay the old checkout event. Expect one credited order, one refund, suppressed reminders for the paid opportunity, an unchanged second task and an auditable sales owner. Also test a shared phone number, a withdrawn opt-in and an unsupported campaign identifier.
Lead  Platform lead and independent QA reviewer

Start these tests in phase 0. Pass isolation tests before inviting any external business or using another company’s live data.

[ ] S1.01 · Self-service signup (Build) — Create two businesses from scratch. Verify owner email, invite two roles, resume a failed setup and retry without duplicating accounts.

Owner / build / evidence / reviewer / status — Open

[ ] S1.02 · Automatic provisioning (Adapt) — Create a separate Chatwoot account, teams and inbox mapping per business. Check a partial failure safely resumes. No global token reaches clients.

Owner / build / evidence / reviewer / status — Open

[ ] S1.03 · Brand and configuration (Build) — Change logo, colours, sender, locale, currency, working week and a verified custom domain for one business. The other stays unchanged.

Owner / build / evidence / reviewer / status — Open

[ ] S1.04 · Identity and staff access (Build) — Use one login, MFA for privileged roles and explicit workspace switching. Revoke an employee and verify active sessions lose access immediately.

Owner / build / evidence / reviewer / status — Open

[ ] S1.05 · Isolation across records (Build) — Use identical phone numbers, email addresses, offer codes and order references in two workspaces. Verify queries, exports and reports stay separate.

Owner / build / evidence / reviewer / status — Open

[ ] S1.06 · Isolation beyond screens (Build) — Verify files, live notifications, search results, queues, cached data, backups and AI retrieval never return a second company’s content.

Owner / build / evidence / reviewer / status — Open

[ ] S1.07 · Channel ownership (Build) — Link separate test numbers and accounts. Reject conflicting ownership, route incoming events correctly and revoke one token without affecting the other.

Owner / build / evidence / reviewer / status — Open

[ ] S1.08 · Support access (Build) — A platform operator sees health and totals only. Grant time-limited support access with a reason and business approval. Test expiry and audit.

Owner / build / evidence / reviewer / status — Open

[ ] S1.09 · No-code onboarding (Build) — A nontechnical owner adds a catalogue, selects a pipeline, connects a test channel, invites staff and sends a test reply without a developer.

Owner / build / evidence / reviewer / status — Open

[ ] S1.10 · Second industry (Verify) — Run an unrelated retailer with no OET account or software. Sell an item using the standard catalogue, record payment and show fulfilment without course labels.

Owner / build / evidence / reviewer / status — Open
Lead  Product owner, billing engineer and operations lead

Start metering during phase 0. Complete every lifecycle and recovery check before accepting paying customers.

[ ] S2.01 · Plans and trials (Build) — Create a trial, apply a seat allowance, add a number, change plan and check future renewal terms. No developer or deployment is required.

Owner / build / evidence / reviewer / status — Open

[ ] S2.02 · Hosted subscription billing (Adapt) — Test successful renewal, failed payment, grace period, recovery, invoice, cancellation, refund and resubscription in a provider sandbox.

Owner / build / evidence / reviewer / status — Open

[ ] S2.03 · Usage and cost controls (Build) — Reconcile unique billable events for seats, channels, AI and messaging. Show remaining allowance, forecast, alerts and spending cap behaviour.

Owner / build / evidence / reviewer / status — Open

[ ] S2.04 · Separate money flows (Build) — A client’s customer pays for a product. Platform subscription revenue must not change. Paying the SaaS invoice must not change merchant sales.

Owner / build / evidence / reviewer / status — Open

[ ] S2.05 · Imports and integrations (Build) — Preview a CSV, map fields, reject errors and replay safely. Test signed API events, scoped keys, outbound webhooks, retries and revocation.

Owner / build / evidence / reviewer / status — Open

[ ] S2.06 · Optional WhatsApp history (Adapt) — Test authorised import and refusal. De-duplicate history and live events. Imported records cannot cause sends, missed-reply alerts or new sales.

Owner / build / evidence / reviewer / status — Open

[ ] S2.07 · Fair capacity (Build) — Simulate a busy workspace and a quiet one. Verify queue fairness, per-client limits, independent pause controls and workspace-level health alerts.

Owner / build / evidence / reviewer / status — Open

[ ] S2.08 · Export and closure (Build) — Export a single workspace, revoke integrations, cancel jobs and execute the agreed retention process. Verify closure leaves the other business intact.

Owner / build / evidence / reviewer / status — Open

[ ] S2.09 · Safe operation (Build) — Test a one-workspace restore, migration rollback, expired credentials, failed reminders and a provider outage. Alert the correct operator and owner.

Owner / build / evidence / reviewer / status — Open

[ ] S2.10 · Release to paying businesses (Verify) — Show licence evidence, privacy and processing terms, actual provider approvals, cost report, support route, monitoring and both pilot sign-offs.

Owner / build / evidence / reviewer / status — Open
Lead  Technical lead with the OET owner

Prove the external dependencies before changing any live number or moving data.

[ ] 0.01 · Open-source baseline (Reuse) — Start a pinned Community build without Enterprise code. Record versions, licences, notices and the update procedure.

Owner / build / evidence / reviewer / status — Open

[ ] 0.02 · Channel approvals (Verify) — List the owner, permissions, approval state and test account for every channel. Keep unavailable channels open.

Owner / build / evidence / reviewer / status — Open

[ ] 0.03 · Same WhatsApp number (Verify) — Check the real number’s eligibility without disconnecting it. Pilot on an eligible test number and verify replies and phone echoes both ways.

Owner / build / evidence / reviewer / status — Open

[ ] 0.04 · Groups and old messages (Verify) — Document what remains on the phone. Demonstrate any authorised archive separately. Never mark group or old-chat sync as working without evidence.

Owner / build / evidence / reviewer / status — Open

[ ] 0.05 · Voice and files (Verify) — Receive, play and send supported audio, photos and documents. Show a useful retry or file-type message on failure.

Owner / build / evidence / reviewer / status — Open

[ ] 0.06 · Identity and access (Verify) — Prove one login works on desktop and mobile. Try direct record links, search, downloads and exports as a restricted test user.

Owner / build / evidence / reviewer / status — Open

[ ] 0.07 · Board compatibility (Adapt) — Open one customer with two package enquiries and separate deadlines. Editing either must leave the other intact.

Owner / build / evidence / reviewer / status — Open

[ ] 0.08 · Website contract (Verify) — Agree sample events for registration, checkout, payment, refund and activation. Confirm stable order, account and product identifiers.

Owner / build / evidence / reviewer / status — Open

[ ] 0.09 · AI and catalogue access (Verify) — Read an approved, dated offer and an expired one. Confirm which services may process redacted text and audio and their budget limits.

Owner / build / evidence / reviewer / status — Open

[ ] 0.10 · First complete demo (Build) — Show one mock enquiry, draft, human reply, tracked link, verified test payment and cancelled reminder. Confirm one order and one sale.

Owner / build / evidence / reviewer / status — Open
Lead  Inbox engineer and sales supervisor

Staff can handle enquiries in one place, with access restricted from the first pilot.

[ ] 1.01 · WhatsApp team inbox (Reuse) — Two named staff see the correct shared queue via the official Cloud API. Replayed inbound events produce a single message.

Owner / build / evidence / reviewer / status — Open

[ ] 1.02 · Other sales channels (Reuse) — Receive and answer one real test thread each on Instagram, Messenger, website chat, email and Telegram. Keep the original channel visible.

Owner / build / evidence / reviewer / status — Open

[ ] 1.03 · Assignment and workload (Adapt) — Assign by availability, language, team and open workload. With everyone away, place the chat in a visible queue and alert a supervisor.

Owner / build / evidence / reviewer / status — Open

[ ] 1.04 · Handover and notes (Reuse) — Transfer ownership with a private note and mention. The new owner sees context, the customer sees neither internal item.

Owner / build / evidence / reviewer / status — Open

[ ] 1.05 · Safe simultaneous replies (Adapt) — Show who is replying. When a phone or staff reply arrives, warn the second sender and retain the unsent draft.

Owner / build / evidence / reviewer / status — Open

[ ] 1.06 · Customer history (Reuse) — Show the permitted timeline, account link, profession, country, language, interests, labels and contact details beside the conversation.

Owner / build / evidence / reviewer / status — Open

[ ] 1.07 · Find and filter (Reuse) — Search by name, phone or verified email. Save views by owner, channel, status, course and pending reply. Check restricted results.

Owner / build / evidence / reviewer / status — Open

[ ] 1.08 · Fast replies and hours (Reuse) — Insert an approved Arabic or English saved reply, attach a file, and trigger an out-of-hours acknowledgement without counting it as human.

Owner / build / evidence / reviewer / status — Open

[ ] 1.09 · Permissions and audit (Build) — Exercise each role against UI, API and files. Block unauthorised reads and exports. Log sensitive reads, changes, senders and denied actions.

Owner / build / evidence / reviewer / status — Open

[ ] 1.10 · Simple navigation (Adapt) — Show Today, Inbox and Customers. Open a task directly in the chat. Return without losing the draft, position or selected customer.

Owner / build / evidence / reviewer / status — Open
Lead  OET platform engineer and finance reviewer

A sale must match the website. A conversation alone cannot confirm a payment.

[ ] 2.01 · Registration matching (Build) — Link a verified account by secure sign-in or confirmed identifier. Two people sharing a number must trigger a choice without leaking details.

Owner / build / evidence / reviewer / status — Open

[ ] 2.02 · Course and offer lookup (Build) — Fetch current package, eligibility, region, currency, discount, expiry and inclusions from OET. Stale data blocks automatic quotes.

Owner / build / evidence / reviewer / status — Open

[ ] 2.03 · Separate opportunities (Adapt) — Move two opportunities for one student independently through New, Interested, Offer sent, Awaiting payment, Paid, Active or Lost.

Owner / build / evidence / reviewer / status — Open

[ ] 2.04 · Tracked checkout (Build) — Send the correct OET checkout link with an opaque referral ID. Preserve the originating campaign, opportunity and staff owner.

Owner / build / evidence / reviewer / status — Open

[ ] 2.05 · Payment confirmation (Build) — Accept only a trusted OET payment event. A screenshot, browser return, duplicate notification or chat message cannot mark a sale paid.

Owner / build / evidence / reviewer / status — Open

[ ] 2.06 · Access confirmation (Build) — Show Paid separately from Active. Raise an assigned alert if access is delayed. Confirm when the platform activates the subscription.

Owner / build / evidence / reviewer / status — Open

[ ] 2.07 · Refunds and renewals (Build) — Reconcile partial and full refunds, renewals and top-ups. Preserve original credit and count each distinct settled order once.

Owner / build / evidence / reviewer / status — Open

[ ] 2.08 · Manual sales (Build) — Record a verified offline payment with a unique reference and reviewer. A matching online record triggers review before double counting.

Owner / build / evidence / reviewer / status — Open

[ ] 2.09 · Recovery and sync (Build) — Replay duplicates and late events in reverse order. Reconcile daily with OET and surface unmatched records with a repair action.

Owner / build / evidence / reviewer / status — Open

[ ] 2.10 · Sales overview (Adapt) — Filter opportunities by employee, status, course and date. Confirm pipeline value, pending payments and confirmed subscriptions against test orders.

Owner / build / evidence / reviewer / status — Open
Lead  Automation engineer and sales supervisor

Every outstanding action has an owner and deadline. Customers can stop reminders.

[ ] 3.01 · Follow-up scheduling (Adapt) — Choose later today, tomorrow or a specific local time. Assign a person, add a note, reschedule or complete without leaving the thread.

Owner / build / evidence / reviewer / status — Open

[ ] 3.02 · Today and overdue (Build) — Show new, unanswered, due, overdue and awaiting-payment work. Clicking a count opens the exact filtered list with oldest urgent cases first.

Owner / build / evidence / reviewer / status — Open

[ ] 3.03 · Escalation rules (Build) — Test configured working hours, holidays and time zones. Warn the owner first, then notify the manager and permit reassignment.

Owner / build / evidence / reviewer / status — Open

[ ] 3.04 · Interested customers (Build) — Preview and schedule an approved follow-up. Pause it on reply, opt-out, sale, closure or manual hold. Record why it stopped.

Owner / build / evidence / reviewer / status — Open

[ ] 3.05 · Checkout recovery (Build) — A stale checkout triggers one eligible reminder. Recheck payment immediately before sending and suppress it if finance data is unavailable.

Owner / build / evidence / reviewer / status — Open

[ ] 3.06 · Consent and limits (Build) — Record consent source, scope and time. Test English and Arabic stop requests, quiet hours, frequency caps and immediate suppression.

Owner / build / evidence / reviewer / status — Open

[ ] 3.07 · WhatsApp rules (Adapt) — Test both sides of the 24-hour window. Require approved templates outside it. If unavailable, create an internal task and explain why.

Owner / build / evidence / reviewer / status — Open

[ ] 3.08 · Delivery failures (Adapt) — Display sent, delivered, read where supported, and failed. Avoid repeat sends on uncertain delivery. Offer a safe manual resolution.

Owner / build / evidence / reviewer / status — Open

[ ] 3.09 · Customer satisfaction (Reuse) — Send one eligible survey after resolution in the customer’s language. Link the response to the correct thread and flag low ratings.

Owner / build / evidence / reviewer / status — Open

[ ] 3.10 · Manager controls (Build) — Demonstrate pause by workflow, channel or all outreach, a preview with sample recipients and a send history. Manual replies still work.

Owner / build / evidence / reviewer / status — Open
Lead  AI engineer and bilingual reviewer

AI assists the team. Managers decide which findings affect an employee’s record.

[ ] 4.01 · Grounded reply drafts (Build) — Draft in English or Egyptian Arabic using approved OET sources. Show the source and date. Staff can edit, send or discard.

Owner / build / evidence / reviewer / status — Open

[ ] 4.02 · Accurate pricing (Build) — Test region, offer expiry, Tutor Book eligibility and package inclusions. Use the website quote for figures. Ask for help on conflicts.

Owner / build / evidence / reviewer / status — Open

[ ] 4.03 · Voice transcription (Adapt) — Transcribe Arabic, English and mixed voice notes from both sides. Show the original audio, speaker and editable transcript.

Owner / build / evidence / reviewer / status — Open

[ ] 4.04 · Voice quality review (Build) — Apply the same checks to staff voice and text. Flag unclear names or numbers for listening. Never penalise ambiguous transcription.

Owner / build / evidence / reviewer / status — Open

[ ] 4.05 · Factual checks (Build) — Compare sent claims to the offer valid at send time. Flag wrong prices, omitted conditions and promises absent from the approved catalogue.

Owner / build / evidence / reviewer / status — Open

[ ] 4.06 · Review queue (Build) — Show the customer question, exact disputed reply, source, proposed correction and reason. Jump to the original message or audio.

Owner / build / evidence / reviewer / status — Open

[ ] 4.07 · Manager decision (Build) — Accept, amend, dismiss or reopen a finding with a reason. Preserve history. Never auto-send corrections or count unapproved penalties.

Owner / build / evidence / reviewer / status — Open

[ ] 4.08 · Lead prioritisation (Build) — Rank by stated interest, checkout activity and recency. Show reasons and allow override. Keep every unanswered lead visible regardless of score.

Owner / build / evidence / reviewer / status — Open

[ ] 4.09 · AI failure handling (Build) — Simulate timeout, stale catalogue, exhausted budget and an instruction hidden in a chat. Manual replies continue and no unverified action runs.

Owner / build / evidence / reviewer / status — Open

[ ] 4.10 · Quality calibration (Build) — Compare with bilingual human labels before launch. Record false flags and missed errors by language, medium and category after every model change.

Owner / build / evidence / reviewer / status — Open
Lead  Analytics engineer, QA lead and owner

Reconcile metrics against known events, then release only after all required checks pass.

[ ] 5.01 · Manager overview (Adapt) — Show daily and weekly volumes, pending replies, overdue work, follow-ups, quality and payment counts. Drill into supporting records.

Owner / build / evidence / reviewer / status — Open

[ ] 5.02 · Team performance (Adapt) — Compare employees by date, team and channel. Verify first human response, unanswered count, reviewed quality and satisfaction with test chats.

Owner / build / evidence / reviewer / status — Open

[ ] 5.03 · Conversion and revenue (Build) — Verify per-agent sales, conversion and net receipts after a transfer, refund and repeat order. Team totals must reconcile to finance.

Owner / build / evidence / reviewer / status — Open

[ ] 5.04 · Ad attribution (Build) — Check Facebook, Instagram, TikTok, direct, organic and unknown journeys. Preserve campaign IDs and distinguish inferred from confirmed links.

Owner / build / evidence / reviewer / status — Open

[ ] 5.05 · Spend and ROAS (Build) — Import spend by campaign, date and currency. Reimport the same file without duplicates. Missing or zero spend shows an unavailable ratio.

Owner / build / evidence / reviewer / status — Open

[ ] 5.06 · Lost sales (Build) — Select a reason in one tap. Compare reasons by course and source, allow reopening and link a recovered sale to the original opportunity.

Owner / build / evidence / reviewer / status — Open

[ ] 5.07 · Reports and exports (Adapt) — Filter, compare periods and export permitted customer, sales and employee data. Check masked fields, expiry and an audit entry for each download.

Owner / build / evidence / reviewer / status — Open

[ ] 5.08 · Usability test (Build) — Five first-time users each complete the five tasks on page 2 without coaching. Repeat failed tasks on phone and desktop after fixes.

Owner / build / evidence / reviewer / status — Open

[ ] 5.09 · Operational readiness (Build) — Test a dropped webhook, provider outage, backlog alert, restore and rollback. Verify no lost messages, duplicate sales or duplicate reminders.

Owner / build / evidence / reviewer / status — Open

[ ] 5.10 · Final acceptance (Verify) — Obtain evidence for every row, owner sign-off, training, cost limits, credentials handover and a release checklist. Open blockers stay visible.

Owner / build / evidence / reviewer / status — Open
[Chatwoot Community repository](https://github.com/chatwoot/chatwoot)

[Chatwoot core licence](https://github.com/chatwoot/chatwoot/blob/develop/LICENSE)

[Self-hosted edition limits](https://www.chatwoot.com/pricing/self-hosted-plans)

[Chatwoot-Kanban tasks and board](https://github.com/CrisAlva1414/Chatwoot-Kanban)

[WaCRM features and licence](https://github.com/ArnasDon/wacrm)

[Whisper multilingual speech](https://github.com/openai/whisper)

[Chatwoot Dashboard Apps](https://www.chatwoot.com/hc/user-guide/articles/1677691702-how-to-use-dashboard-apps)

[Chatwoot webhook events](https://developers.chatwoot.com/api-reference/webhooks/add-a-webhook)

[WhatsApp messaging policy](https://business.whatsapp.com/policy)

[Message window and templates](https://www.chatwoot.com/hc/user-guide/articles/1754940076-whatsapp-templates)

[Agent reporting definitions](https://app.chatwoot.com/hc/user-guide/articles/1795601793-how-reports-work-controls-metrics-and-who-gets-credit-eedd87)

[WhatsApp satisfaction surveys](https://www.chatwoot.com/hc/user-guide/articles/1768303449-whats_app-csat-surveys-in-chatwoot)

[Meta setup and coexistence](https://app.chatwoot.com/hc/user-guide/articles/1752129193-how-to-use-whatsapp-embedded-signup)

[Chatwoot Enterprise licence](https://github.com/chatwoot/chatwoot/blob/develop/enterprise/LICENSE)

[Kanban licence](https://github.com/CrisAlva1414/Chatwoot-Kanban/blob/main/LICENSE)

[WaCRM licence](https://github.com/ArnasDon/wacrm/blob/main/LICENSE)

[Platform account creation](https://developers.chatwoot.com/api-reference/accounts/create-an-account)

[Chatwoot FOSS and paid terms](https://www.chatwoot.com/terms-of-service)

[OWASP multi-tenant guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html)

[PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)

[Meta provider onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview)

[Meta coexistence and history](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)

[Stripe customer portal](https://docs.stripe.com/customer-management)

[Stripe subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks)
Start now by inspecting the workspace, preserving the acceptance contract, selecting the pinned Community build and running the first working two-business flow. Use the full checklist as the definition of done. Continue implementing after the first demonstration. Give me a usable product, verifiable evidence and a clear account of anything that still requires external approval.