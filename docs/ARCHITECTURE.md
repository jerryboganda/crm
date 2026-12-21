# Local architecture and operations

```mermaid
flowchart LR
  Person[Staff browser] --> Identity[Better Auth server session]
  Identity --> App[Workspace routes]
  App --> Scope[Transaction-local workspace and runtime role]
  Scope --> DB[(PostgreSQL or embedded PGlite)]
  Worker[Internal reminder worker] --> Jobs[Due job IDs]
  Jobs --> Scope
  App --> Local[Local inbox fixture]
  Sandbox[Signed sandbox merchant event] --> Verify[Verify timestamp and signature]
  Verify --> Scope
  Smoke[Local integration harness] --> CW[Chatwoot Community API]
```

The browser sends a requested workspace ID. The server checks and locks active membership using the authenticated user before reading protected data. PostgreSQL row-level security and composite foreign keys constrain tenant tables. The embedded fixture uses one migration and authentication connection and `SET LOCAL ROLE crm_runtime` for product transactions. The [standard PostgreSQL mode](POSTGRES.md) uses two separately authenticated non-owner pools and verifies their privileges at startup. A separate process applies schema migrations with an administrative connection. Both modes set and clear tenant context at transaction boundaries.

| Role | Current scope |
| --- | --- |
| Owner | Workspace membership, assignment, catalogue, messages, opportunities, follow-ups and sandbox checkout |
| Manager | Workspace conversations, assignment, offers, tasks and sandbox checkout. Team-level scopes are pending |
| Agent | Assigned conversations, attached opportunities, messages and tasks |
| Finance | Read-only sales and catalogue. Conversation text, customer details and mutations are restricted |
| Platform operator | No operator account in this build. The local health endpoint returns readiness and runtime mode |

## Business state

Chatwoot will own message history and transport. Until the live mapping is verified, the local message sink holds synthetic incoming, outgoing and private messages. A reply compares the last known message ID with the current conversation before saving. The request ID prevents duplicate inserts for replayed requests. A checked quote snapshots the catalogue price and currency. An opaque checkout reference points to the quote. Recording the first sent checkout freezes the opportunity’s sales owner. Editing a catalogue row leaves existing quotes intact.

The merchant owns the commerce events. The fixture contract requires `x-event-time` (Unix seconds within five minutes) and `x-event-signature` (hex HMAC-SHA256 of `time.raw_body`). The isolated test harness derives its workspace key from the local fixture secret. A real merchant must use its published signature or another documented verification path before mapping events into this contract. Example synthetic body follows.

```json
{"id":"test-payment-1","ref":"0123456789abcdef0123456789abcdef","occurredAt":"2040-01-01T10:30:00.000Z","event":"payment","orderId":"merchant-order-1","amount":10000,"currency":"GBP"}
```

The receiver persists a scoped event and updates the order in the same transaction. It serializes settlement decisions within each workspace and takes order locks in the same order as replies. It matches the sent quote amount, currency and expiry. An event with the wrong amount or unmapped reference is retained for review. A mismatched signature fails before writes. Payment credits a settled order once and cancels scheduled tasks on its opportunity. Fulfilment is a separate event. Refunds are append-only by merchant refund reference and cannot exceed receipts. Pending refund or fulfilment can apply after a preceding settlement arrives. Checkout events leave settled state intact. Subscription billing remains open.

## Internal reminders

The owner selects an IANA business time zone. Follow-up presets use that zone and the app stores UTC instants. Manually entered ambiguous or skipped times are rejected with a staff-facing error. The PostgreSQL worker reads only due job identifiers across workspaces. It processes each under its own tenant context, locks the scheduled task and records its alert in the same transaction that acknowledges the job. Concurrent workers cannot emit a second alert for the same schedule. Rescheduling replaces the pending job and resets the alert, while cancellation removes the job. The Today drill-down lists each task with its conversation. The internal worker does not send customer messages or apply working-hours escalation rules.

## Local recovery and checks

- The embedded app applies pending SQL migrations before starting. For a local backup, stop the server and copy the `.data` directory to protected storage. Restore the backup against the same version before testing an upgrade. The fixture reset moves the data to a separate archive. Treat an archive as sensitive and remove it after the agreed local retention period. Follow [the PostgreSQL guide](POSTGRES.md) for a separate database.
- Test failures or outage exercises belong in `docs/STATUS.md` and the evidence ledger. Health and the settlement and reply tests are currently implemented. A production repair queue, alerting, storage retention, tested restoration across PostgreSQL instances and queue replay are pending.
- Runtime infrastructure costs depend on the database, private object store, queue, messaging runtime and storage. Variable costs are provider-priced message units, AI text units, transcription minutes, storage-months, egress and payment service charges. No rates or subscription price are assumed. An operator can use these units when assembling approved rates and budget limits.

## Pilot evidence

The developer fixture checks service behaviour and Chromium at widths 360, 390, 768, 1280 and 1440. It does not replace screen-reader review, zoom and slow-network validation, operator recovery exercises or the five-person usability study. Record time and errors for each of the five staff tasks on phone and desktop and repeat after fixes. The [desktop evidence](evidence/demo-desktop.png) and [Arabic mobile evidence](evidence/demo-mobile-ar.png) use synthetic records only.
