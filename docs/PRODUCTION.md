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
| `CRM_SIGNUP` | Set to `open` to allow public registration. While it is closed, invited people and owners approved in the service console can register |
| `CRM_CHATWOOT_URL`, `CRM_CHATWOOT_PLATFORM_TOKEN` | Optional pair. Message server address and platform app token. With them each new business gets its own message account. The token reaches every client account, so it stays on the server |
| `CRM_META_APP_SECRET` | Optional. Secret of the platform's Meta app. Checks deliveries of past WhatsApp chats |
| `CRM_CLIENT_DOMAIN` | Optional. Parent of one address per client, such as `clients.example.com`. Needs a wildcard DNS record and certificate |
| `CRM_DOMAIN_TARGET` | Optional. Host name that a client's own domain points to. Needs a certificate for each client domain |
| `CRM_DNS_SERVERS` | Optional. Resolver addresses for the ownership check. The system resolver is used otherwise |

`CRM_LOCAL_AUTH_MAIL_DIR` and `STARTUP_DB` must be absent. Run migrations with `NODE_ENV=production` and `CRM_MIGRATION_DATABASE_URL`. Expose the app only through the proxy, because request limits read the forwarded address.

Keep `CRM_CREDENTIAL_KEYS` in a password manager outside the server and its backups. Without it, a restored database cannot open client connections and each client must reconnect.

## Worker

Run `npm run worker` beside the app with the same settings. It sets up message accounts, sends replies, copies customers' files, recovers missed messages, shares out new conversations, sends queued mail, checks client domains, raises due alerts and escalations, applies authenticator resets and removes expired counters. Several workers can run together. The service console reports when no worker has checked in for two minutes. `CRM_WORKER` starts the same work inside the local app and belongs to development only.

## Operators

An operator is an ordinary verified account with an authenticator, added on the server:

```bash
npm run operator -- add person@example.com
npm run operator -- remove person@example.com
npm run operator -- list
```

The command uses `CRM_MIGRATION_DATABASE_URL`, because the app's own logins cannot add an operator. The console at `/operator` shows health, stopped jobs and totals for each business. It holds no messages or customer details. To look inside a business, an operator gives a reason and the owner approves it. Access is read only, ends by itself after the hours the request named, 24 at most, and both sides can end it sooner. A request nobody answers closes after seven days. Each request, approval, opened record and ending is in that business's audit log.

An operator can also approve a new owner while registration is closed, and start the reset of a lost authenticator. The reset waits 24 hours, warns the person by email, and stops if they object or sign in with the authenticator.

## Client connections

Owners manage keys under **Settings → Connections**. A new shop key leaves the previous one working for one day unless the owner stops it. Webhook addresses carry the workspace: `/api/webhooks/merchant/<workspace>` and `/api/webhooks/chatwoot/<workspace>`. Each delivery is checked against that workspace's own secret, account and inboxes. Each business gets its Chatwoot account from the worker when the platform settings are present. Without them, the owner connects an existing account through the API.

## Request limits

Limits live in `request_limits`, so every app process shares them. The figures are in `src/limits.ts`. Sign-in and registration allow three attempts per address in ten seconds in production. The worker removes expired counters.

## Refusals

A refused read, export or change is written to the audit log of the workspace it targeted as `access.denied`, with the attempted action. One account adds at most about 100 such rows per workspace each hour.

## Rollback for migrations 013 to 027

Migrations run forward only. Take a dump before upgrading.

| Migration | Going back |
| --- | --- |
| `013-completion-stage`, `014-contacts-and-teams` | Restore the dump. `014` moves names and phones into contacts and drops the old columns, so the earlier app cannot read the new schema |
| `015-integrations`, `016-request-limits` | Additive. The earlier app runs on this schema. Clients then need the previous signing arrangement, so prefer fixing forward |
| `017-contact-profile`, `018-jobs`, `020-chatwoot-provisioning`, `021-branding-and-addresses` | Additive. The earlier app ignores the new columns and tables. Client addresses stop opening, and queued jobs wait until the newer worker returns. Message accounts already created stay on the message server |
| `019-invitations-and-setup` | Changes existing invitation and business rows. Restore the dump, or fix forward |
| `022-operators-and-support` | Additive. End open support grants before going back, because the earlier app cannot show or end them. It does not honour them either |
| `023-messaging` | Restore the dump, or fix forward. It moves the chat's channel, message states and alerts into new columns and triggers that the earlier app does not fill. Stop the worker first, so no reply is half sent. Messages stay on the message server, and the next catch-up reads them again |
| `024-live-access` | Additive. Drop its two triggers to go back |
| `025-sales-and-connectors` | Restore the dump, or fix forward. It moves each offer's item into offer lines and drops the old column, so the earlier app cannot read offers. Ask each connected website to keep its events and send them again after the restore. Repeats change nothing |
| `026-outreach` | Pause everything under **Settings → Automatic follow-ups** and stop the worker first. Then restore the dump, or fix forward. The earlier app cannot show a customer's own stop request or the two new alerts, and it does not run messages planned for later |
| `027-ai` | Additive. Pause everything under **Settings → AI help** and stop the worker first. The earlier app runs on this schema and ignores AI services, approved answers, transcripts, findings and priorities. Queued AI jobs wait until the newer worker returns. Disconnect the services too if the newer app will not return, so no unused keys stay stored |

A rollback has not been rehearsed on production data. That belongs to S2.09 and 5.09.
