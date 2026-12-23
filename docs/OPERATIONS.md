# Running the service

For the person who runs the server. Settings are explained in [PRODUCTION.md](PRODUCTION.md).

## What runs

`deploy/compose.yml` describes one installation. Every container has a fixed ceiling and gives way to its neighbours when the processor is busy.

| Container | Work | Memory limit |
| --- | --- | --- |
| `app` | Screens, API and incoming webhooks | 768 MB |
| `worker` | Everything that happens later: replies, reminders, comparisons, mail | 512 MB |
| `db` | PostgreSQL for this product | 768 MB |
| `files` | Private file store | 512 MB |
| `keeper` | Nightly backup, weekly test restore, watching, email to the operator | 384 MB |
| `chat`, `chat-jobs`, `chat-db`, `chat-redis` | Chatwoot Community, the only sender of messages | 2.7 GB together |
| `prepare`, `chat-prepare` | Create logins, bucket and tables, then end | |

Only `app` and `chat` join the network of the reverse proxy. No container opens a port to the internet, and the databases and file stores have no route out.

## First installation

1. Copy the `deploy` folder to the server.
2. Create the settings. The script writes random secrets into `deploy/env`, shows none of them and never replaces existing ones.

   ```bash
   ./make-env.sh production https://crm.example.com https://chat.example.com operator@example.com
   ```

3. Copy `CRM_CREDENTIAL_KEYS`, `CRM_BACKUP_PASSWORD` and `CRM_BACKUP_SALT` into a password manager. A backup is useless without them.
4. Fill in the mail account in `env/app.env` and the place for backups in `env/keeper.env`.
5. Set `CRM_EDGE_NETWORK` to the network of the reverse proxy, then build and start one commit.

   ```bash
   CRM_EDGE_NETWORK=proxy_network ./up.sh production <commit>
   ```

6. Point the proxy at `crm-app:3000` for the app and `crm-chat:3000` for the message server. Turn off response buffering for `/api/live`.
7. Open `/api/health` and `/api/health/work`. Both must answer 200. The second one reports `backup` until the first backup outside the server succeeds.
8. Add yourself as an operator with `docker compose exec` and the command under **Operators** in [PRODUCTION.md](PRODUCTION.md#operators), using the settings of `env/owner.env`.

`./up.sh staging <commit>` starts a private rehearsal instead. It has its own volumes, certificate and mailbox, and one port on the server's own loopback.

## Upgrading and going back

Take a backup first, then start the new commit:

```bash
docker compose -p conversation-sales exec keeper node scripts/keeper.mjs backup
./up.sh production <new commit>
```

Migrations run before the new app starts. If the new version misbehaves, read the row of each new migration in [the rollback table](PRODUCTION.md#rollback). Where the row says additive, start the earlier commit with `up.sh`. Where it says restore, follow **The whole server** below with the dump you just took, then start the earlier commit.

## Backups

The keeper works every night at `CRM_BACKUP_HOUR`, in UTC. It writes both databases and both file stores to `CRM_BACKUP_REMOTE`, encrypted before they leave, and reads each dump back to compare it. Once a week it puts the newest dump into a spare database and counts what came back. Copies older than `CRM_BACKUP_DAYS` go, and the newest always stays.

`CRM_BACKUP_REMOTE` is an [rclone](https://rclone.org/overview/) path. Its account settings are `RCLONE_CONFIG_…` variables in `env/keeper.env`. While the path is a folder on the same server, the keeper says so by email every day and the backup does not count as good.

## What the keeper tells you

It looks every five minutes and writes when two looks in a row find the same problem, once a day while it lasts, and when it ends.

| Message | First thing to do |
| --- | --- |
| The app does not answer | `docker compose ps`, then the log of `app`. A failed start names the settings to fix |
| The worker stopped | The log of `worker`. Nothing is lost, because waiting work stays in the database |
| Work has waited more than 15 minutes | Service console, stopped and waiting jobs. One client's trouble can be held there |
| The last backup failed, or is older than 26 hours | The log of `keeper`. It tries again every hour |
| The weekly test restore failed | The log of `keeper`. Take a new backup and run the test again before trusting the old one |
| The message server does not answer | The logs of `chat` and `chat-jobs`. Replies wait and go out later |
| The disk is almost full | Remove old images first: `docker image ls conversation-sales` |
| The public address does not open | The proxy, the certificate and DNS, in that order |

Owners hear about their own connections, stopped automatic work and unsent messages inside the app and by email. They do not hear about the server.

## Getting back what was lost

### One business

Put the dump into a spare database, look, then bring the records back. Other businesses are not touched, and what the business did after the backup stays.

```bash
npm run restore -- look <business>
npm run restore -- bring <business>
```

`CRM_BACKUP_DATABASE_URL` names the spare database. The first command changes nothing and lists every table with what would happen to it. Files that are missing from the store are named, so they can be copied from the backup.

### The whole server

1. Stop `app`, `worker`, `chat` and `chat-jobs`.
2. Restore both dumps into empty databases, and both file stores.
3. Run `npm run restore -- server`. It signs everyone out, repeats every erasure made since the dump, stops messages that were planned, looks up replies that were on their way out, and holds automatic follow-ups for every business.
4. Start the containers. Check a few businesses, then release the follow-ups in the service console.
5. Ask connected shops to send again what they sent since the dump. Repeats change nothing.

## Keys

- **A client's key leaked.** The owner replaces it under **Settings → Connections** or **Developer access**. Stopping the old key takes effect at once.
- **The server's encryption key leaked.** Add a new highest version to `CRM_CREDENTIAL_KEYS`, keep the old one, restart, and have each client replace what was stored under the old one.
- **The message server's platform token leaked.** Replace it in Chatwoot's console, then in `env/app.env`.
