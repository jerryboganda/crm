# PostgreSQL integration

The local integration path uses regular PostgreSQL through node-postgres. Staff and merchant events remain synthetic. Development accepts loopback addresses only. [Production settings](PRODUCTION.md) are separate. The embedded database remains the default for a quick local rehearsal.

## Disposable integration test

Start an isolated PostgreSQL 18.7 cluster on `127.0.0.1`. This Windows run used EDB’s PostgreSQL `18.7-4` x64 archive with SHA-256 `c9bf7cec5fc3943bd89a3212db22d23394b1b14fa021432395bd1cbd05e77347`. The GitHub workflow uses the digest-pinned official PostgreSQL 18.7 image. [PostgreSQL Windows binaries](https://www.postgresql.org/download/windows/) · [18.7 release notes](https://www.postgresql.org/docs/release/18.7/)

Use a secret manager to set `CRM_TEST_ADMIN_URL` to the dedicated maintenance database `/postgres` and provide `CRM_TEST_RUNTIME_PASSWORD` and `CRM_TEST_IDENTITY_PASSWORD` as distinct test-only credentials. Run `npm.cmd run test:postgres`. Only the disposable test cluster should have these roles. The runner creates `crm_runtime` and `crm_identity` if absent, preserves existing role credentials and applies migrations twice to a fresh randomly named database. The application and browser subprocess receive the two restricted application URLs. The runner drops the database it created after the suite completes. It retains the role logins for subsequent disposable runs.

To reproduce from the local cluster created in this workspace, use the files in the ignored `.pg-local` directory. Keep the database on loopback and store the credentials privately. The PowerShell commands read the values without displaying them.

If the disposable cluster is stopped, start it before setting the credentials.

```powershell
$pgRoot = (Resolve-Path -LiteralPath '.pg-local').Path
& (Join-Path $pgRoot 'binaries/pgsql/bin/pg_ctl.exe') -D (Join-Path $pgRoot 'cluster') -l (Join-Path $pgRoot 'postgres.log') -o '-h 127.0.0.1 -p 55432' -w start
```

```powershell
$pgSecret = Get-Content -Raw -LiteralPath '.pg-local/admin-password'
$pgRoles = Get-Content -Raw -LiteralPath '.pg-local/roles.json' | ConvertFrom-Json
$env:CRM_TEST_ADMIN_URL = 'postgresql://crm_test_admin:' + $pgSecret + '@127.0.0.1:55432/postgres'
$env:CRM_TEST_RUNTIME_PASSWORD = $pgRoles.runtime
$env:CRM_TEST_IDENTITY_PASSWORD = $pgRoles.identity
npm.cmd run test:postgres
```

## Load test

With the same three variables set, one command makes a database, builds and starts the app and the worker, lets 50 people work for half an hour and removes what it made. It writes the figures to [LOAD.md](LOAD.md).

```powershell
npm.cmd run test:load
```

`npm.cmd run test:load -- short` checks the command itself with ten people in about two minutes after the build. It writes to `test-results/load-short.md`. The command ends with an error when a message is lost, doubled or late, when a request fails, or when a real browser or a process reports a fault.

## Run the application against a dedicated local database

Use a separate database for persistent integration work. The database owner applies `npm.cmd run db:migrate` with `CRM_MIGRATION_DATABASE_URL`. The migration session holds a PostgreSQL advisory transaction lock while it applies versioned scripts. A database administrator enables login for `crm_runtime` and `crm_identity` with independently managed passwords. Run the app with `CRM_DATABASE_URL` pointing to `crm_runtime`, `CRM_AUTH_DATABASE_URL` pointing to `crm_identity`, and an explicit `AUTH_SECRET` of at least 32 characters. Both connection URLs must refer to the same database. Pass the migration credentials only to the migration command.

The runtime startup checks reject role memberships, dangerous role attributes, `CREATE` access to the application schema and access across the product and identity pools. It verifies forced row-level security and non-owner access for all workspace tables. Product transactions set both actor and workspace for the duration of a single checked-out connection. Connection reuse after a rollback is included in the test. [node-postgres transactions](https://node-postgres.com/features/transactions) · [PostgreSQL row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

Run `npm.cmd run worker` alongside a persistent local PostgreSQL app with the same `CRM_DATABASE_URL`. This worker uses only the restricted product login. It wakes due internal staff reminders, records alerts and releases jobs cancelled by payment or closure. When a staff member refreshes Today, ready alerts open directly to their opportunity. The worker and tests reuse the same transaction processor. The embedded demo lists due tasks without running the separate worker.

The worker also processes unanswered conversations. Owners open **Working hours and escalations** from Today to set the weekly opening intervals, holiday dates and two deadlines: a warning after three working minutes and a reply target of five. A business from before migration 085 keeps the times it had. New workspaces start with Monday to Friday, 09:00 to 17:00 in the business time zone. The first unanswered message starts the clock, and it stops when a person's reply has really left. A hand-over does not restart it. The warning goes to whoever has the chat, or to the supervisors of its team when nobody has it. At the target the owner and the managers are told. Both appear in Today and as notices, also on phones, and go when the wait ends. The owner can choose that a late chat then moves to the next free person. Either can open the conversation, and managers and owners can reassign it from the Inbox. The worker records these alerts inside the product. Provider messages and history import are outside this flow.

Back up the dedicated integration database before changing schemas. Roll back with the pre-upgrade dump restored to a new offline database and switch the two connection URLs together after testing. Automated checks apply migrations twice on a fresh PostgreSQL database and upgrade and restore the embedded fixture. Single-workspace restoration, migration rollback rehearsal, production TLS, service hosts, retention and recovery alarms are open.

## How long an upgrade takes

All outstanding migrations run in one transaction. Either all of them are there afterwards or none. They lock the tables they change until the end, so the app cannot work meanwhile: plan a short pause.

Measured on 2026-12-26, from the last release (migration 034) to migration 169, on PostgreSQL 18.7 on a Windows desktop computer:

| Messages | Conversations | Customers | Orders | Size | Time |
| --- | --- | --- | --- | --- | --- |
| 2,074 | 315 | 315 | 210 | 17 MB | 1.6 seconds |
| 1,020,034 | 150,015 | 150,015 | 100,010 | 861 MB | 2 minutes 13 seconds |

The rows were made up and stood in one business. Another server has other disks, so measure there with a copy of the real database before you promise a time. An upgrade needs free disk space for the tables it rewrites. To repeat this, set `CRM_TEST_UPGRADE_COPIES=10000` and run `npm.cmd run test:postgres -- tests/upgrade-time.spec.ts`. It makes a database of its own and removes it.

**The database owner.** `CRM_MIGRATION_DATABASE_URL` has to belong to a superuser, as it does in `deploy/compose.yml`. The migrations create roles, give functions to them and carry rows over in tables that hide rows from their owner. A hosted database without a superuser needs an administrator to prepare this first: the roles `crm_runtime`, `crm_identity`, `crm_directory_reader`, `crm_schedule_reader`, `crm_operator_reader`, `crm_session_closer` and `crm_eraser`, all without login, inheritance or `BYPASSRLS`, and an owner that has `BYPASSRLS` and may `SET ROLE` to each of them. That second way has not been rehearsed.

## Verify email and password recovery locally

Set `CRM_LOCAL_AUTH_MAIL_DIR` to an ignored private directory such as `.data/identity-mail` before starting the loopback app. Register a synthetic `.test` address and open the verification link from its new mailbox file. On the sign-in screen, **Forgot password?** generates a local reset link. Treat mailbox files as credentials and open them only from the local test environment. Password reset revokes active sessions. **Sign out other sessions** leaves the current session active. [Better Auth email and password](https://better-auth.com/docs/authentication/email-password) · [Better Auth session management](https://better-auth.com/docs/concepts/session-management)

`npm.cmd run test:verified-auth` uses a disposable mailbox with PGlite. The same command runs against native PostgreSQL when the disposable cluster variables from this guide are set. An authenticator app is optional for business accounts and required for the service console, and it is asked for at every sign-in once someone turned it on. Enter the displayed setup key manually and save the one-time recovery codes in a private password manager. A reset ends existing sessions and the next sign-in still requires MFA. The workflow uses Better Auth's enrollment, authenticator challenge and backup codes. Administrator-assisted authenticator replacement and production mail delivery remain open. [Better Auth two-factor documentation](https://better-auth.com/docs/plugins/2fa)
