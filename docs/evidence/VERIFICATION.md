# Local verification

`0.1.0-fixture` passed on Windows with Node 26.12.1, npm 11.20.0 and Chromium 161.0.8219.4.

| Command | Result |
| --- | --- |
| `npm.cmd ci` | Clean install from the lockfile. npm audit reported zero known vulnerabilities at execution time |
| `npm.cmd run types` | Passed |
| `npm.cmd run format` | Passed |
| `npm.cmd run build` | Next.js 16.5.3 compiled the app and seven routes. Fixture database access remains disabled in production mode |
| `npm.cmd test` | Four tests passed in 22.0 seconds with the loopback demo running separately. The manifest validated 80 acceptance IDs |
| `npm.cmd run release:check` | Exit 1 as expected. All final acceptance IDs are open |
| `npm.cmd run test:chatwoot` | Exit 2. A disposable Chatwoot runtime and its local provisioning token are unavailable |

## Automated results

- `browser.spec.ts` rehearsed signup, a retail workspace, Today to Inbox navigation, an edited catalogue-backed reply, draft retention, a staff reminder, sandbox payment and cancellation. It checked horizontal overflow in English and Arabic at 360, 390, 768, 1280 and 1440 pixels. [Desktop inbox](demo-desktop.png) · [Arabic mobile inbox](demo-mobile-ar.png)
- `sale.spec.ts` exercised real HTTP routes and authenticated sessions. It checked synthetic education, retail and blank workspaces, mismatched tenant and price, one-use invitation, assignment, immediate access revocation for an existing session, frozen sales credit, signature enforcement, delivery replay, a duplicated partial refund, settlement after the refund arrives, delayed fulfilment, stale checkout, one opportunity-specific reminder cancellation and owner-only masked CSV. The shared synthetic phone, catalogue code and merchant order reference did not merge across workspaces.
- `storage.spec.ts` closed and reopened a disk-backed database, dumped it and loaded the archive into an isolated fresh PGlite process. Rows survived and the runtime role returned nothing without context. Both tenants had the same catalogue code and separate amounts. The first transaction’s context did not survive into the next. This checks a local fixture archive and the local role, with dedicated PostgreSQL and single-workspace restoration still pending.
- `chatwoot.spec.ts` checked documented Platform and Application API paths, separate bearer credentials, rejection of redirects and response validation using a deterministic transport fixture. Real CE startup and API exchange are separate checks.

## Verification still open

The live Chatwoot harness, connector and sandbox merchant contracts, production Postgres and worker tests, operational recovery, accessibility validation beyond browser layout assertions, bilingual AI calibration and real-user acceptance were skipped. Five-person usability, pilot sign-offs and owner approval have no evidence in this build. See [status](../STATUS.md) and [provider gates](../PROVIDERS.md).
