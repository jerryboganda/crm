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

[What to have ready before the first paying client](RELEASE.md) · [What it costs](COSTS.md) · [What is stored](DATA.md)

## First installation

1. Copy the `deploy` folder to the server.
2. Create the settings. The last word is the Docker network of the reverse proxy. The script writes random secrets into `env`, shows none of them and never replaces existing ones.

   ```bash
   ./make-env.sh production https://crm.example.com https://chat.example.com operator@example.com proxy_network
   ```

3. Copy `CRM_CREDENTIAL_KEYS`, `CRM_BACKUP_PASSWORD` and `CRM_BACKUP_SALT` into a password manager. A backup is useless without them.
4. Fill in the place for backups in `env/keeper.env`. The mail account in `env/app.env` is optional. [Without mail](#without-a-mail-account) people join by link.
5. Build and start one commit. The build is held to two processor cores.

   ```bash
   ./up.sh production <commit>
   ```

6. Point the proxy at `crm-app:3000` for the app and `crm-chat:3000` for the message server. Turn off response buffering for `/api/live`.
7. Open `/api/health` and `/api/health/work`. Both must answer 200. The second one reports `backup` until the first backup outside the server succeeds.
8. Make a link for yourself, open it, create your account. Then make it an operator. Turn on the authenticator under **Settings** first: this account reaches every client, and nothing forces the step.

   ```bash
   ./do.sh production exec keeper node scripts/operator.mjs invite operator@example.com
   ./do.sh production exec keeper node scripts/operator.mjs add operator@example.com
   ```

`./do.sh production` takes any `docker compose` command, such as `ps`, `logs worker` or `restart app`.

`./up.sh staging <commit>` starts a private rehearsal instead. It has its own volumes, certificate and mailbox, and one port on the server's own loopback. `deployed.spec.ts` checks it end to end, and stops parts of it to see that nothing is lost. The first lines of that file name its settings.

## Without a mail account

Leave `CRM_SMTP_URL` and `CRM_MAIL_FROM` empty. Registration then stays closed, and every account starts from a link that someone passes on by hand:

| Who needs in | Who makes the link | Works for |
| --- | --- | --- |
| A new business owner | You, under **New business owners** in the service console | 14 days, one business |
| Staff | The owner, under **Settings → Team access** | 48 hours, one business |
| Staff who forgot a password | Their owner, with **New password link** | 24 hours, once |
| An owner who forgot a password | You, under **Forgotten passwords** | 24 hours, once |
| Someone who lost an authenticator | Their owner at once, or you after a 24-hour wait | |

You can make a password link only for someone who owns a business, for another operator, and for the staff of a business you own yourself. Every such link is written to the activity log of each business the person works in, and the owners of those businesses get a notice on Today with the reason you gave. An account in no business gets no link: the person joins or registers with another email address. Someone who works in two businesses and owns neither has one more step: one business removes them, the other owner makes the link, and the first invites them back. Their past work stays under their name.

If you are locked out yourself, `operator.mjs password <email>` in the keeper makes a password link. The same rule and the same notices apply.

A link works only for the address typed when it was made, and nobody checks that address. Send it to the right person. What you lose without mail: the morning email, warnings to owners outside the app, and the keeper's letters to you. The keeper writes its warnings to `./do.sh production logs keeper` instead, so look there every day, or let an outside monitor watch `/api/health/work`.

## Upgrading and going back

Take a backup first, then start the new commit:

```bash
./do.sh production exec keeper node scripts/keeper.mjs backup
./up.sh production <new commit>
```

Migrations run before the new app starts. If the new version misbehaves, read the row of each new migration in [the rollback table](PRODUCTION.md#rollback). Where the row says additive, start the earlier commit with `up.sh`. Where it says restore, follow **The whole server** below with the dump you just took, then start the earlier commit.

## Backups

The keeper works every night at `CRM_BACKUP_HOUR`, in UTC. It writes both databases and both file stores to `CRM_BACKUP_REMOTE`, encrypted before they leave, and reads each dump back to compare it. Once a week it puts both dumps into spare databases and counts the messages that came back. Copies older than `CRM_BACKUP_DAYS` go, and the newest always stays.

`CRM_BACKUP_REMOTE` is an [rclone](https://rclone.org/overview/) path. Its account settings are `RCLONE_CONFIG_…` variables in `env/keeper.env`. While the path is a folder on the same server, the keeper says so by email every day and the backup does not count as good.

## What the keeper tells you

It looks every five minutes and writes when two looks in a row find the same problem, once a day while it lasts, and when it ends.

| Message | First thing to do |
| --- | --- |
| The app does not answer | `./do.sh production ps`, then the log of `app`. A failed start names the settings to fix |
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

The keeper opens a backup beside the live database. Then look, and bring the records back. Other businesses are not touched, and what the business did after the backup stays.

```bash
./do.sh production exec keeper node scripts/keeper.mjs list
./do.sh production exec keeper node scripts/keeper.mjs open latest
./do.sh production exec keeper node scripts/restore.mjs look <business>
./do.sh production exec keeper node scripts/restore.mjs bring <business>
./do.sh production exec keeper node scripts/keeper.mjs close
```

`look` changes nothing. It lists each table where the backup and the business differ, and what `bring` would do. Records that both have but that differ stay as they are, unless `--replace=<table>` names the table. Files missing from the store are named, so they can be copied from the backup.

### The whole server

On a new server, copy the saved `env` folder or its keys into place and run `up.sh` first, so the databases and logins exist.

1. Stop everything that writes, then put back both databases and both file stores.

   ```bash
   ./do.sh production stop app worker chat chat-jobs keeper
   ./do.sh production run --rm --user root --volume conversation-sales_chat-files:/chat-files keeper node scripts/keeper.mjs replace latest --everything
   ./do.sh production run --rm keeper node scripts/restore.mjs server
   ```

   `replace` brings both databases back beside the live ones first. If either copy is damaged, it stops there and replaces nothing.

   The last command signs everyone out, repeats every erasure made since the backup, stops messages that were planned, looks up replies that were on their way out, and holds automatic follow-ups for every business.
2. Start again with `./up.sh production <commit>`. Use the commit that made the backup, or a newer one.
3. Check a few businesses, then release the follow-ups in the service console.
4. Ask connected shops to send again what they sent since the backup. Repeats change nothing.

## Keys

- **A client's key leaked.** The owner replaces it under **Settings → Connections** or **Developer access**. Stopping the old key takes effect at once.
- **The server's encryption key leaked.** Add a new highest version to `CRM_CREDENTIAL_KEYS`, keep the old one, restart, and have each client replace what was stored under the old one.
- **The message server's platform token leaked.** Replace it in Chatwoot's console, then in `env/app.env`.
- **`AUTH_SECRET` leaked.** Turn off your own authenticator first, because the stored ones cannot be read with a new secret. Then replace the value in `env/app.env` and restart. Everyone signs in again, and people with an authenticator need a reset. Unsubscribe links in emails already sent stop working too, because the same secret signs them.
- **The secret of the Meta app leaked.** Reset it in Meta's app settings and replace `CRM_META_APP_SECRET` and the message server's `WHATSAPP_APP_SECRET` together. The verify token under **Public pages** changes with it. Meta asks for it only when you save the webhook address again.

## Requests from Meta

**Service console → Public pages** lists the last 20. Nothing there needs an answer from you.

| Shown | Meaning |
| --- | --- |
| **removed** | That many connections ended because of the request |
| **still being removed** | The message server has not let go of them yet. This normally takes minutes. If it stays, look at the stopped jobs in the console |
| **nothing stored under this person** | No connected account is known under that person's number at Meta. Every connected key is then checked, and one that was removed at Meta is disconnected. The status page says so too |

A person who writes to you with a code can read its state at `/data-deletion`. Whoever wrote to a business as a customer has to ask that business, which removes them under **Settings → Your data**.
