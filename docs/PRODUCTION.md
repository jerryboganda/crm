# Production settings and rollback

The app starts in production only when every setting below is present and valid. A failed start names the settings to fix and never prints their values. Nothing is deployed yet.

| Setting | Value |
| --- | --- |
| `APP_ORIGIN` | Public `https` origin without a path |
| `AUTH_SECRET` | At least 32 random characters |
| `CRM_DATABASE_URL` | `crm_runtime` login. Add `?sslmode=verify-full` when the database is outside the private network |
| `CRM_AUTH_DATABASE_URL` | `crm_identity` login on the same database |
| `CRM_CREDENTIAL_KEYS` | `version:base64` pairs of 32-byte keys, separated by commas. The highest version encrypts, and older versions still decrypt |
| `CRM_SMTP_URL`, `CRM_MAIL_FROM` | Mail account and sender. `smtp:` requires TLS except on loopback |
| `CRM_S3_ENDPOINT`, `CRM_S3_BUCKET`, `CRM_S3_ACCESS_KEY`, `CRM_S3_SECRET_KEY` | Private file store. `http` is accepted only for a container on the private network |
| `CRM_TRUSTED_PROXIES` | Addresses or CIDR ranges of the reverse proxy and the CDN |
| `CRM_SIGNUP` | Set to `open` to allow public registration. Registration is closed otherwise |

`CRM_LOCAL_AUTH_MAIL_DIR` and `STARTUP_DB` must be absent. Run migrations with `NODE_ENV=production` and `CRM_MIGRATION_DATABASE_URL`. Expose the app only through the proxy, because request limits read the forwarded address.

Keep `CRM_CREDENTIAL_KEYS` in a password manager outside the server and its backups. Without it, a restored database cannot open client connections and each client must reconnect.

## Client connections

Owners manage keys under **Today → Connections**. A new shop key leaves the previous one working for one day unless the owner stops it. Webhook addresses carry the workspace: `/api/webhooks/merchant/<workspace>` and `/api/webhooks/chatwoot/<workspace>`. Each delivery is checked against that workspace's own secret, account and inboxes. Connecting Chatwoot uses the owner API until automatic provisioning ships.

## Request limits

Limits live in `request_limits`, so every app process shares them. The figures are in `src/limits.ts`. Sign-in and registration allow three attempts per address in ten seconds in production. The worker removes expired counters.

## Refusals

A refused read, export or change is written to the audit log of the workspace it targeted as `access.denied`, with the attempted action. One account adds at most about 100 such rows per workspace each hour.

## Rollback for migrations 013 to 016

Migrations run forward only. Take a dump before upgrading.

| Migration | Going back |
| --- | --- |
| `013-completion-stage`, `014-contacts-and-teams` | Restore the dump. `014` moves names and phones into contacts and drops the old columns, so the earlier app cannot read the new schema |
| `015-integrations`, `016-request-limits` | Additive. The earlier app runs on this schema. Clients then need the previous signing arrangement, so prefer fixing forward |

A rollback has not been rehearsed on production data. That belongs to S2.09 and 5.09.
