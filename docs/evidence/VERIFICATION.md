# Local verification

`0.1.0-postgres-fixture` passed on Windows with Node 26.12.1, npm 11.20.0, Chromium 161.0.8219.4 and native PostgreSQL 18.7. The preceding fixture checkpoint `78f0315` also passed its [GitHub Actions run](https://github.com/jerryboganda/crm/actions/runs/50882062541).

| Command | Result |
| --- | --- |
| `npm.cmd ci` | Clean install from the lockfile. npm audit reported zero known vulnerabilities at execution time |
| `npm.cmd run types` | Passed |
| `npm.cmd run format` | Passed |
| `npm.cmd run build` | Next.js 16.5.3 compiled the app and seven routes. Fixture database access remains disabled in production mode |
| `npm.cmd test` | Five tests passed in 20.9 seconds against PGlite. The manifest validated 80 acceptance IDs |
| `npm.cmd run test:postgres` | Six tests passed in 13.6 seconds against native PostgreSQL 18.7, after migrations ran twice on a new disposable database |
| `npm.cmd run release:check` | Exit 1 as expected. All final acceptance IDs are open |
| `npm.cmd run test:chatwoot` | Exit 2. A disposable Chatwoot runtime and its local provisioning token are unavailable |

## Automated results

- `browser.spec.ts` rehearsed signup, a retail workspace, exact Today drill-down with two tasks on the same thread, an edited catalogue-backed reply, draft retention, scheduling, rescheduling, completion, sandbox payment and cancellation. It rejected a skipped local date and checked horizontal overflow in English and Arabic at 360, 390, 768, 1280 and 1440 pixels. [Desktop inbox](demo-desktop.png) · [Arabic mobile inbox](demo-mobile-ar.png)
- `calendar.spec.ts` exercised tomorrow across a daylight-saving transition, late-evening scheduling in a half-hour time zone, explicit UTC compatibility and rejection of skipped and ambiguous local times.
- `sale.spec.ts` exercised real HTTP routes and authenticated sessions. It checked synthetic education, retail and blank workspaces, mismatched tenant and price, one-use invitations, staff task assignment, immediate access revocation, frozen sales credit, signature enforcement, delivery replay, partial-refund deduplication, settlement after a refund arrives, concurrent settlement using one merchant order ID, delayed fulfilment, stale checkout, one opportunity-specific reminder cancellation and owner-only masked CSV. The shared synthetic phone, catalogue code and merchant order reference stayed separate between workspaces.
- `storage.spec.ts` closed and reopened a disk-backed baseline database, applied later migrations twice and restored its archive into a fresh PGlite process. Both tenants kept separate amounts under the same catalogue code. A missing tenant context returned no tenant rows.
- `postgres.spec.ts` verified separate logins, denial of the other login’s tables and role, same-connection rollback cleanup, row-level denial of an incorrectly scoped write, and both workspaces remaining isolated. Two concurrent worker iterations delivered one alert per workspace for tasks with the same task ID. Cancellation suppressed delivery and rescheduling requeued exactly one alert.
- `chatwoot.spec.ts` checked documented Platform and Application API paths, separate bearer credentials, rejection of redirects and response validation using a deterministic transport fixture. Real CE startup and API exchange are separate checks.

## Verification still open

The embedded backup test runs only in the fixture suite. Native login, connection reuse and competing worker tests run only in the PostgreSQL suite. The live Chatwoot harness is still blocked on a disposable runtime and token. Real connector and merchant verification, production PostgreSQL and worker deployment, single-workspace restore, accessibility beyond browser checks, bilingual AI calibration and real-user acceptance remain open. See [status](../STATUS.md) and [provider gates](../PROVIDERS.md).
