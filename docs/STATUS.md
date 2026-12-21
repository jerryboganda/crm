# Project status

**Build** `0.1.0-fixture` on `main` in `D:\All Projects\CRM\conversation-sales`. The project origin is [jerryboganda/crm](https://github.com/jerryboganda/crm). The upstream branch listing returned no heads during setup. This is a local development checkpoint.

**Release** Blocked. The [manifest](requirements.json) records all 80 acceptance IDs, 65 cross-cutting entries and 551 linked subcases. Implementation stands at 1 implemented, 23 partial and 56 open. Verification stands at 22 with local fixture evidence and 58 pending. All 80 still need final acceptance and approval. Subcases generated from sentences and semicolon-separated clauses still need review for individual clauses that share a sentence. See the [evidence ledger](requirement-evidence.json).

## Working locally

- Persistent loopback dev mode with passwords handled by Better Auth, education and retail samples, and a third blank workspace.
- English and Arabic Today, Inbox and Customers screens. An editable reply, private note, catalogue-backed quote, opaque checkout and internal task can be used from a single conversation. The reminders are internal records in this build.
- A signed settlement confirms one sale and cancels only the paid opportunity’s reminders. A late checkout leaves the paid state intact. A duplicated partial refund is ignored. Separate fulfilment can arrive later, and the staff credit stays with the first sent offer after an assignment changes.
- Local one-use invitations, assignment and revocation. Owner-only settled sales CSV, isolated per workspace, excludes buyer details, protects catalogue cells from formula interpretation and records an audit event.
- Community Chatwoot adapter and separate loopback harness selected against the pinned API. Vendor contract verification is against documentation and a deterministic boundary double.

## Resume

```powershell
Set-Location -LiteralPath 'D:\All Projects\CRM\conversation-sales'
git status --short --branch
git remote -v
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd test
npm.cmd run format
npm.cmd run types
npm.cmd run build
npm.cmd run release:check
```

The release command intentionally exits 1 while any mandatory row is unresolved. See [verification](evidence/VERIFICATION.md) for the last passing fixture build, test coverage and live checks that were skipped. To use the build, run `npm.cmd run bootstrap` and open [the loopback app](http://127.0.0.1:3100).

## Next executable work

On an available Docker host, run the three Compose commands and then `npm.cmd run test:chatwoot` from [the provider recipe](PROVIDERS.md). The current host’s missing container runtime blocks that live test. Use its two synthetic accounts to prove account and inbox binding, then connect the verified provider path to the branded UI with signed ingress, a transactional send outbox and safe reconciliation.

The next independent implementation task is to give the product a standard PostgreSQL runtime with a separate non-owner login, migrations and a connection pool. Re-run the existing tenant-safety tests against it, including scope reset on reused connections and jobs with missing context. Add the product worker and object storage before live connectors. Keep the PGlite fixture path as a deterministic CI mode.

## Open work and evidence

Production authentication, verified email, MFA, full operator and team controls, channel eligibility, coexistence and import, signed ingress for real channels, attachments, delivery tracking, safe retries and recovery, real merchant catalogue/checkout, stock, manual order review, renewals and reconciliation remain open. The billing lifecycle, metering, outreach rules, AI and transcription, marketing analytics, comprehensive accessibility and operations exercises, and first-time staff and pilot sign-offs are also open. Provider owners, scope and test requirements are in [PROVIDERS.md](PROVIDERS.md). The IDs and original requirement text live in the [checklist](ACCEPTANCE.md).
